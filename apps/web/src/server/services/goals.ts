import "server-only";
import {
  goalEntryInput,
  goalInput,
  goalPace,
  goalPatch,
  goalProgress,
  localDay,
  milestoneInput,
  milestonePatch,
} from "@lifepilot/core/habits";
import { areas, goalEntries, goalMilestones, goals, tasks } from "@lifepilot/db";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "../db";
import { HttpError, notFound } from "../http";
import { listHabits } from "./habits";

export type GoalRow = typeof goals.$inferSelect;

async function assertArea(userId: string, areaId?: string | null) {
  if (!areaId) return;
  const [a] = await db.select({ id: areas.id }).from(areas).where(and(eq(areas.id, areaId), eq(areas.userId, userId)));
  if (!a) throw new HttpError(422, "invalid", "That area doesn't exist.");
}

async function getOwned(userId: string, id: string) {
  const [g] = await db.select().from(goals).where(and(eq(goals.id, id), eq(goals.userId, userId)));
  if (!g) throw notFound("That goal");
  return g;
}

/** The measure fields of a goal input, as columns. Clearing the measure clears its progress too. */
function measureColumns(measure: { unit: string; start: number; target: number } | null | undefined) {
  if (measure === undefined) return {};
  if (measure === null) return { measureUnit: null, measureStart: null, measureTarget: null, measureCurrent: null };
  return { measureUnit: measure.unit, measureStart: measure.start, measureTarget: measure.target };
}

const startedOn = (g: GoalRow, tz: string) => localDay(g.createdAt, tz);

function summarise(g: GoalRow, milestones: { done: boolean }[], linked: { done: boolean }[], tz: string) {
  const measure = g.measureUnit != null && g.measureStart != null && g.measureTarget != null ? { unit: g.measureUnit, start: g.measureStart, target: g.measureTarget } : null;
  const progress = goalProgress({ measure, current: g.measureCurrent, milestones, tasks: linked });
  const today = localDay(new Date(), tz);
  return {
    ...g,
    measure,
    progress,
    pace: g.status === "active" ? goalPace(progress, startedOn(g, tz), g.targetDate, today) : null,
    startedOn: startedOn(g, tz),
    counts: {
      milestones: milestones.length,
      milestonesDone: milestones.filter((m) => m.done).length,
      tasks: linked.length,
      tasksDone: linked.filter((t) => t.done).length,
    },
  };
}
export type GoalSummary = ReturnType<typeof summarise>;

export async function listGoals(userId: string, tz: string, opts: { status?: "active" | "done" | "dropped" | "all" } = {}) {
  const status = opts.status ?? "active";
  const rows = await db
    .select()
    .from(goals)
    .where(and(eq(goals.userId, userId), status === "all" ? undefined : eq(goals.status, status)))
    .orderBy(asc(goals.targetDate), asc(goals.sortOrder), asc(goals.createdAt));
  if (!rows.length) return [];
  const ids = rows.map((g) => g.id);
  const [ms, ts] = await Promise.all([
    db.select({ goalId: goalMilestones.goalId, doneAt: goalMilestones.doneAt }).from(goalMilestones).where(inArray(goalMilestones.goalId, ids)),
    db
      .select({ goalId: tasks.goalId, status: tasks.status })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), inArray(tasks.goalId, ids), ne(tasks.status, "archived"))),
  ]);
  return rows.map((g) =>
    summarise(
      g,
      ms.filter((m) => m.goalId === g.id).map((m) => ({ done: m.doneAt != null })),
      ts.filter((t) => t.goalId === g.id).map((t) => ({ done: t.status === "completed" })),
      tz,
    ),
  );
}

/** One goal with everything that feeds it. */
export async function getGoal(userId: string, id: string, tz: string) {
  const g = await getOwned(userId, id);
  const [milestones, linked, entries, allHabits] = await Promise.all([
    db.select().from(goalMilestones).where(eq(goalMilestones.goalId, id)).orderBy(asc(goalMilestones.sortOrder), asc(goalMilestones.createdAt)),
    db
      .select({ id: tasks.id, title: tasks.title, status: tasks.status, dueAt: tasks.dueAt, completedAt: tasks.completedAt })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), eq(tasks.goalId, id), ne(tasks.status, "archived")))
      .orderBy(asc(tasks.completedAt), asc(tasks.dueAt)),
    db.select().from(goalEntries).where(eq(goalEntries.goalId, id)).orderBy(desc(goalEntries.at)).limit(100),
    listHabits(userId, tz),
  ]);
  return {
    ...summarise(
      g,
      milestones.map((m) => ({ done: m.doneAt != null })),
      linked.map((t) => ({ done: t.status === "completed" })),
      tz,
    ),
    milestones,
    tasks: linked,
    entries,
    habits: allHabits.filter((h) => h.goalId === id),
  };
}

export async function createGoal(userId: string, raw: unknown, tz: string) {
  const { measure, ...input } = goalInput.parse(raw);
  await assertArea(userId, input.areaId);
  const [g] = await db
    .insert(goals)
    .values({ ...input, ...measureColumns(measure), userId, sortOrder: Date.now() / 1000 })
    .returning();
  return getGoal(userId, g!.id, tz);
}

export async function updateGoal(userId: string, id: string, raw: unknown, tz: string) {
  const { measure, status, ...patch } = goalPatch.parse(raw);
  await assertArea(userId, patch.areaId);
  const current = await getOwned(userId, id);
  const values: Partial<typeof goals.$inferInsert> = { ...patch, ...measureColumns(measure) };
  if (status && status !== current.status) {
    values.status = status;
    values.completedAt = status === "done" ? new Date() : null;
  }
  await db.update(goals).set(values).where(eq(goals.id, id));
  return getGoal(userId, id, tz);
}

export async function deleteGoal(userId: string, id: string) {
  const res = await db.delete(goals).where(and(eq(goals.id, id), eq(goals.userId, userId))).returning({ id: goals.id });
  if (!res.length) throw notFound("That goal");
}

// ── Milestones ──────────────────────────────────────────────────────────
export async function addMilestone(userId: string, goalId: string, raw: unknown, tz: string) {
  const input = milestoneInput.parse(raw);
  await getOwned(userId, goalId);
  await db.insert(goalMilestones).values({ ...input, goalId, userId, sortOrder: Date.now() / 1000 });
  return getGoal(userId, goalId, tz);
}

export async function updateMilestone(userId: string, goalId: string, milestoneId: string, raw: unknown, tz: string) {
  const { done, ...patch } = milestonePatch.parse(raw);
  const values: Partial<typeof goalMilestones.$inferInsert> = { ...patch };
  if (done !== undefined) values.doneAt = done ? new Date() : null;
  const res = await db
    .update(goalMilestones)
    .set(values)
    .where(and(eq(goalMilestones.id, milestoneId), eq(goalMilestones.goalId, goalId), eq(goalMilestones.userId, userId)))
    .returning({ id: goalMilestones.id });
  if (!res.length) throw notFound("That milestone");
  return getGoal(userId, goalId, tz);
}

export async function deleteMilestone(userId: string, goalId: string, milestoneId: string, tz: string) {
  const res = await db
    .delete(goalMilestones)
    .where(and(eq(goalMilestones.id, milestoneId), eq(goalMilestones.goalId, goalId), eq(goalMilestones.userId, userId)))
    .returning({ id: goalMilestones.id });
  if (!res.length) throw notFound("That milestone");
  return getGoal(userId, goalId, tz);
}

// ── Measurements ────────────────────────────────────────────────────────
/** Records where a measurable goal stands now ("75.5 kg today"). */
export async function addEntry(userId: string, goalId: string, raw: unknown, tz: string) {
  const input = goalEntryInput.parse(raw);
  const g = await getOwned(userId, goalId);
  if (g.measureUnit == null) throw new HttpError(422, "invalid", "This goal doesn't track a number.");
  await db.transaction(async (tx) => {
    await tx.insert(goalEntries).values({ ...input, goalId, userId });
    await tx.update(goals).set({ measureCurrent: input.value }).where(eq(goals.id, goalId));
  });
  return getGoal(userId, goalId, tz);
}

export async function deleteEntry(userId: string, goalId: string, entryId: string, tz: string) {
  await getOwned(userId, goalId);
  await db.transaction(async (tx) => {
    const res = await tx
      .delete(goalEntries)
      .where(and(eq(goalEntries.id, entryId), eq(goalEntries.goalId, goalId), eq(goalEntries.userId, userId)))
      .returning({ id: goalEntries.id });
    if (!res.length) throw notFound("That entry");
    // The goal's number goes back to the latest remaining entry.
    const [latest] = await tx.select({ value: goalEntries.value }).from(goalEntries).where(eq(goalEntries.goalId, goalId)).orderBy(desc(goalEntries.at)).limit(1);
    await tx.update(goals).set({ measureCurrent: latest?.value ?? null }).where(eq(goals.id, goalId));
  });
  return getGoal(userId, goalId, tz);
}

export async function goalsForExport(userId: string) {
  const [gs, ms, es] = await Promise.all([
    db.select().from(goals).where(eq(goals.userId, userId)),
    db.select().from(goalMilestones).where(eq(goalMilestones.userId, userId)),
    db.select().from(goalEntries).where(eq(goalEntries.userId, userId)),
  ]);
  return gs.map((g) => ({ ...g, milestones: ms.filter((m) => m.goalId === g.id), entries: es.filter((e) => e.goalId === g.id) }));
}
