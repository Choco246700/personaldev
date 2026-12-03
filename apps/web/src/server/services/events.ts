import "server-only";
import { occurrencesBetween } from "@lifepilot/core/recurrence";
import { eventInput, eventPatch } from "@lifepilot/core/schemas";
import { events, reminders, tasks } from "@lifepilot/db";
import { and, eq, gt, isNotNull, isNull, lt, or } from "drizzle-orm";
import { db } from "../db";
import { HttpError, notFound } from "../http";

export type EventRow = typeof events.$inferSelect;

/** A concrete occurrence: one-off events map 1:1, recurring ones expand. */
export interface Occurrence extends EventRow {
  occurrenceId: string;
  occurrenceStart: Date;
  occurrenceEnd: Date;
  recurring: boolean;
}

export async function listOccurrences(userId: string, from: Date, to: Date, tz: string): Promise<Occurrence[]> {
  if (to.getTime() - from.getTime() > 1000 * 60 * 60 * 24 * 120) {
    throw new HttpError(422, "invalid", "Ask for at most 120 days at a time.");
  }
  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.userId, userId),
        or(
          and(isNull(events.recurrence), lt(events.startsAt, to), gt(events.endsAt, from)),
          and(isNotNull(events.recurrence), lt(events.startsAt, to)),
        ),
      ),
    );

  const out: Occurrence[] = [];
  for (const e of rows) {
    if (!e.recurrence) {
      out.push({ ...e, occurrenceId: e.id, occurrenceStart: e.startsAt, occurrenceEnd: e.endsAt, recurring: false });
      continue;
    }
    const dur = e.endsAt.getTime() - e.startsAt.getTime();
    // Include occurrences that started before `from` but are still running.
    const starts = occurrencesBetween(e.recurrence, e.startsAt, new Date(from.getTime() - dur), to, tz);
    for (const s of starts) {
      const end = new Date(s.getTime() + dur);
      if (end <= from || s >= to) continue;
      out.push({
        ...e,
        occurrenceId: `${e.id}:${s.toISOString()}`,
        occurrenceStart: s,
        occurrenceEnd: end,
        recurring: true,
      });
    }
  }
  return out.sort((a, b) => a.occurrenceStart.getTime() - b.occurrenceStart.getTime());
}

async function assertTask(userId: string, taskId: string | null | undefined) {
  if (!taskId) return;
  const [t] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)));
  if (!t) throw new HttpError(422, "invalid", "The linked task doesn't exist.");
}

export async function getEvent(userId: string, id: string) {
  const [e] = await db.select().from(events).where(and(eq(events.id, id), eq(events.userId, userId)));
  if (!e) throw notFound("That event");
  const linked = await db
    .select({ id: reminders.id, offsetMinutes: reminders.offsetMinutes })
    .from(reminders)
    .where(and(eq(reminders.eventId, id), eq(reminders.status, "pending")));
  return { ...e, remindMinutesBefore: linked[0]?.offsetMinutes ?? null };
}

export async function createEvent(userId: string, raw: unknown) {
  const { remindMinutesBefore, ...input } = eventInput.parse(raw);
  await assertTask(userId, input.taskId);
  return db.transaction(async (tx) => {
    const [e] = await tx
      .insert(events)
      .values({ ...input, userId, startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt) })
      .returning();
    if (remindMinutesBefore != null) {
      await tx.insert(reminders).values({
        userId,
        title: e!.title,
        remindAt: new Date(e!.startsAt.getTime() - remindMinutesBefore * 60_000),
        offsetMinutes: remindMinutesBefore,
        category: "appointment",
        eventId: e!.id,
      });
    }
    return { ...e!, remindMinutesBefore: remindMinutesBefore ?? null };
  });
}

export async function updateEvent(userId: string, id: string, raw: unknown) {
  const { remindMinutesBefore, ...patch } = eventPatch.parse(raw);
  const current = await getEvent(userId, id);
  await assertTask(userId, patch.taskId);
  const startsAt = patch.startsAt ? new Date(patch.startsAt) : current.startsAt;
  const endsAt = patch.endsAt ? new Date(patch.endsAt) : current.endsAt;
  if (endsAt < startsAt) throw new HttpError(422, "invalid", "The event has to end after it starts.");

  return db.transaction(async (tx) => {
    const [e] = await tx
      .update(events)
      .set({ ...patch, startsAt, endsAt })
      .where(and(eq(events.id, id), eq(events.userId, userId)))
      .returning();

    // Keep event-relative reminders in step with the event.
    if (remindMinutesBefore === null) {
      await tx.delete(reminders).where(and(eq(reminders.eventId, id), eq(reminders.status, "pending")));
    } else {
      const offset = remindMinutesBefore ?? current.remindMinutesBefore;
      if (offset != null) {
        const remindAt = new Date(startsAt.getTime() - offset * 60_000);
        const updated = await tx
          .update(reminders)
          .set({ remindAt, offsetMinutes: offset, title: e!.title })
          .where(and(eq(reminders.eventId, id), eq(reminders.status, "pending")))
          .returning({ id: reminders.id });
        if (!updated.length && remindMinutesBefore != null) {
          await tx.insert(reminders).values({
            userId,
            title: e!.title,
            remindAt,
            offsetMinutes: offset,
            category: "appointment",
            eventId: id,
          });
        }
      }
    }
    return { ...e!, remindMinutesBefore: remindMinutesBefore === undefined ? current.remindMinutesBefore : remindMinutesBefore };
  });
}

export async function deleteEvent(userId: string, id: string) {
  const res = await db
    .delete(events)
    .where(and(eq(events.id, id), eq(events.userId, userId)))
    .returning({ id: events.id });
  if (!res.length) throw notFound("That event");
}
