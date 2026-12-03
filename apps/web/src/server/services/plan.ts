import "server-only";
import { planDay } from "@lifepilot/core/planner";
import { planAccept } from "@lifepilot/core/schemas";
import { atTimeIn, dayRangeIn } from "@lifepilot/core/time";
import { events, tasks } from "@lifepilot/db";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { HttpError } from "../http";
import { listOccurrences } from "./events";
import { getPreferences } from "./preferences";
import { plannableTasks } from "./tasks";

/**
 * Proposes a plan for today. Nothing is written until the user accepts it.
 */
export async function proposePlan(userId: string, tz: string) {
  const prefs = await getPreferences(userId);
  const now = new Date();
  const [dayStart, dayEnd] = dayRangeIn(now, tz);
  const [occurrences, candidates] = await Promise.all([
    listOccurrences(userId, dayStart, dayEnd, tz),
    plannableTasks(userId, dayRangeIn(now, tz, 8)[1]),
  ]);

  // Tasks that already have a focus block today are planned.
  const alreadyBlocked = new Set(occurrences.filter((o) => o.kind === "focus" && o.taskId).map((o) => o.taskId!));
  const fixed = occurrences.filter((o) => !o.allDay);

  const plan = planDay(
    candidates
      .filter((t) => !alreadyBlocked.has(t.id) && !t.parentId)
      .map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority as 0 | 1 | 2 | 3,
        dueAt: t.dueAt,
        estimateMinutes: t.estimateMinutes,
        postponeCount: t.postponeCount,
      })),
    fixed.map((o) => ({ start: o.occurrenceStart, end: o.occurrenceEnd, title: o.title })),
    {
      now,
      windowStart: atTimeIn(now, prefs.dayStart, tz),
      windowEnd: atTimeIn(now, prefs.dayEnd, tz),
      focusBlockMinutes: prefs.focusBlockMinutes,
      breakMinutes: prefs.breakMinutes,
      load: prefs.planLoad,
    },
  );
  return { ...plan, fixed: fixed.length };
}

export async function acceptPlan(userId: string, raw: unknown) {
  const { blocks } = planAccept.parse(raw);
  const ids = [...new Set(blocks.map((b) => b.taskId))];
  const owned = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.userId, userId), inArray(tasks.id, ids)));
  if (owned.length !== ids.length) throw new HttpError(422, "invalid", "Some tasks in the plan no longer exist.");

  return db.transaction(async (tx) => {
    const created = await tx
      .insert(events)
      .values(
        blocks.map((b) => ({
          userId,
          title: b.title,
          startsAt: new Date(b.startsAt),
          endsAt: new Date(b.endsAt),
          kind: "focus" as const,
          taskId: b.taskId,
        })),
      )
      .returning();
    for (const id of ids) {
      const first = blocks.filter((b) => b.taskId === id).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0]!;
      await tx
        .update(tasks)
        .set({ status: "scheduled", startAt: new Date(first.startsAt) })
        .where(and(eq(tasks.id, id), eq(tasks.userId, userId), inArray(tasks.status, ["inbox", "next", "scheduled"])));
    }
    return { created: created.length };
  });
}
