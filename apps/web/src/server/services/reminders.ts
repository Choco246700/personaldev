import "server-only";
import { nextOccurrence } from "@lifepilot/core/recurrence";
import { reminderAction, reminderInput } from "@lifepilot/core/schemas";
import { documents, events, reminders, tasks } from "@lifepilot/db";
import { and, asc, desc, eq, inArray, lte } from "drizzle-orm";
import { db } from "../db";
import { HttpError, notFound } from "../http";

export type ReminderRow = typeof reminders.$inferSelect;

export async function listReminders(userId: string) {
  const [active, history] = await Promise.all([
    db
      .select()
      .from(reminders)
      .where(and(eq(reminders.userId, userId), inArray(reminders.status, ["pending", "fired"])))
      .orderBy(asc(reminders.remindAt))
      .limit(300),
    db
      .select()
      .from(reminders)
      .where(and(eq(reminders.userId, userId), inArray(reminders.status, ["done", "dismissed"])))
      .orderBy(desc(reminders.updatedAt))
      .limit(30),
  ]);
  return { active, history };
}

async function assertLinks(userId: string, taskId?: string | null, eventId?: string | null, documentId?: string | null) {
  if (documentId) {
    const [d] = await db.select({ id: documents.id }).from(documents).where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
    if (!d) throw new HttpError(422, "invalid", "The linked document doesn't exist.");
  }
  if (taskId) {
    const [t] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)));
    if (!t) throw new HttpError(422, "invalid", "The linked task doesn't exist.");
  }
  if (eventId) {
    const [e] = await db.select({ id: events.id }).from(events).where(and(eq(events.id, eventId), eq(events.userId, userId)));
    if (!e) throw new HttpError(422, "invalid", "The linked event doesn't exist.");
  }
}

export async function createReminder(userId: string, raw: unknown) {
  const input = reminderInput.parse(raw);
  await assertLinks(userId, input.taskId, input.eventId, input.documentId);
  const [r] = await db
    .insert(reminders)
    .values({ ...input, userId, remindAt: new Date(input.remindAt) })
    .returning();
  return r!;
}

export async function deleteReminder(userId: string, id: string) {
  const res = await db
    .delete(reminders)
    .where(and(eq(reminders.id, id), eq(reminders.userId, userId)))
    .returning({ id: reminders.id });
  if (!res.length) throw notFound("That reminder");
}

export async function actOnReminder(userId: string, id: string, raw: unknown) {
  const action = reminderAction.parse(raw);
  const [current] = await db.select().from(reminders).where(and(eq(reminders.id, id), eq(reminders.userId, userId)));
  if (!current) throw notFound("That reminder");

  const values: Partial<typeof reminders.$inferInsert> = {};
  switch (action.action) {
    case "snooze":
      values.status = "pending";
      values.remindAt = new Date(Date.now() + action.minutes * 60_000);
      values.snoozeCount = current.snoozeCount + 1;
      values.firedAt = null;
      break;
    case "reschedule":
      values.status = "pending";
      values.remindAt = new Date(action.remindAt);
      values.firedAt = null;
      break;
    case "dismiss":
      values.status = "dismissed";
      break;
    case "done":
      values.status = "done";
      break;
  }
  const [r] = await db.update(reminders).set(values).where(eq(reminders.id, id)).returning();
  return r!;
}

/**
 * Marks due reminders as fired and returns them for delivery. For recurring
 * reminders (or reminders on recurring events) the next one is scheduled at
 * the same time so the series never stalls.
 *
 * Called by the in-app poller today; the same function will back the
 * background worker that sends push and email notifications.
 */
export async function fireDueReminders(userId: string, tz: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const due = await tx
      .update(reminders)
      .set({ status: "fired", firedAt: now })
      .where(and(eq(reminders.userId, userId), eq(reminders.status, "pending"), lte(reminders.remindAt, now)))
      .returning();

    for (const r of due) {
      let nextAt: Date | null = null;
      if (r.recurrence) {
        nextAt = nextOccurrence(r.recurrence, r.remindAt, now, tz);
      } else if (r.eventId && r.offsetMinutes != null) {
        const [e] = await tx.select().from(events).where(eq(events.id, r.eventId));
        if (e?.recurrence) {
          const nextStart = nextOccurrence(e.recurrence, e.startsAt, new Date(now.getTime() + r.offsetMinutes * 60_000), tz);
          if (nextStart) nextAt = new Date(nextStart.getTime() - r.offsetMinutes * 60_000);
        }
      }
      if (nextAt) {
        await tx.insert(reminders).values({
          userId,
          title: r.title,
          notes: r.notes,
          remindAt: nextAt,
          category: r.category,
          recurrence: r.recurrence,
          offsetMinutes: r.offsetMinutes,
          taskId: r.taskId,
          eventId: r.eventId,
        });
      }
    }
    return due;
  });
}
