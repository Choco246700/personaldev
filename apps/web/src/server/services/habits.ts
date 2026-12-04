import "server-only";
import {
  addDay,
  checkinInput,
  habitInput,
  habitPatch,
  habitStats,
  localDay,
  scheduleRule,
  weekStart,
  type HabitSchedule,
  type HabitStats,
} from "@lifepilot/core/habits";
import { nextOccurrence } from "@lifepilot/core/recurrence";
import { fromWallClock } from "@lifepilot/core/time";
import { areas, goals, habitCheckins, habits, reminders } from "@lifepilot/db";
import { and, asc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { HttpError, notFound } from "../http";
import { getPreferences } from "./preferences";

export type HabitRow = typeof habits.$inferSelect;
export type HabitWithStats = HabitRow & {
  stats: HabitStats;
  /** Days with a check-in over the last five weeks, oldest first. */
  recent: string[];
};

/** How far back a check-in can be added: a forgotten tick from last week is fine, rewriting history isn't. */
const BACKFILL_DAYS = 7;

async function assertOwned(userId: string, input: { areaId?: string | null; goalId?: string | null }) {
  if (input.areaId) {
    const [a] = await db.select({ id: areas.id }).from(areas).where(and(eq(areas.id, input.areaId), eq(areas.userId, userId)));
    if (!a) throw new HttpError(422, "invalid", "That area doesn't exist.");
  }
  if (input.goalId) {
    const [g] = await db.select({ id: goals.id }).from(goals).where(and(eq(goals.id, input.goalId), eq(goals.userId, userId)));
    if (!g) throw new HttpError(422, "invalid", "That goal doesn't exist.");
  }
}

async function getOwned(userId: string, id: string) {
  const [h] = await db.select().from(habits).where(and(eq(habits.id, id), eq(habits.userId, userId)));
  if (!h) throw notFound("That habit");
  return h;
}

/**
 * Replaces the habit's nudge: removes any pending one and, if the habit is
 * active and has a time, schedules the next at that time on a due day.
 */
async function syncReminder(h: HabitRow, tz: string) {
  await db.delete(reminders).where(and(eq(reminders.habitId, h.id), eq(reminders.status, "pending")));
  if (!h.reminderTime || h.archivedAt) return;
  const rule = scheduleRule(h.schedule);
  const [year, month, day] = h.startDay.split("-").map(Number) as [number, number, number];
  const [hour, minute] = h.reminderTime.split(":").map(Number) as [number, number];
  const anchor = fromWallClock({ year, month, day, hour, minute }, tz);
  // The first due day at that time from now on (the start day itself may not be a due day).
  const first = nextOccurrence(rule, anchor, new Date(Date.now() - 1000), tz);
  if (!first) return;
  await db.insert(reminders).values({ userId: h.userId, title: h.title, remindAt: first, category: "goal", recurrence: rule, habitId: h.id });
}

export async function listHabits(userId: string, tz: string, opts: { archived?: boolean } = {}): Promise<HabitWithStats[]> {
  const rows = await db
    .select()
    .from(habits)
    .where(and(eq(habits.userId, userId), opts.archived ? isNotNull(habits.archivedAt) : isNull(habits.archivedAt)))
    .orderBy(asc(habits.sortOrder), asc(habits.createdAt));
  if (!rows.length) return [];
  const checkins = await db
    .select({ habitId: habitCheckins.habitId, day: habitCheckins.day })
    .from(habitCheckins)
    .where(inArray(habitCheckins.habitId, rows.map((h) => h.id)));
  const byHabit = new Map<string, string[]>();
  for (const c of checkins) byHabit.set(c.habitId, [...(byHabit.get(c.habitId) ?? []), c.day]);
  const { weekStartsOn } = await getPreferences(userId);
  const today = localDay(new Date(), tz);
  const since = addDay(today, -34);
  return rows.map((h) => {
    const days = byHabit.get(h.id) ?? [];
    return {
      ...h,
      stats: habitStats(h.schedule as HabitSchedule, days, today, h.startDay, weekStartsOn),
      recent: days.filter((d) => d >= since).sort(),
    };
  });
}

export async function getHabit(userId: string, id: string, tz: string) {
  const all = await listHabits(userId, tz, { archived: false });
  const found = all.find((h) => h.id === id) ?? (await listHabits(userId, tz, { archived: true })).find((h) => h.id === id);
  if (!found) throw notFound("That habit");
  return found;
}

export async function createHabit(userId: string, raw: unknown, tz: string) {
  const input = habitInput.parse(raw);
  await assertOwned(userId, input);
  const [h] = await db
    .insert(habits)
    .values({ ...input, userId, startDay: localDay(new Date(), tz), sortOrder: Date.now() / 1000 })
    .returning();
  await syncReminder(h!, tz);
  return getHabit(userId, h!.id, tz);
}

export async function updateHabit(userId: string, id: string, raw: unknown, tz: string) {
  const { archived, ...patch } = habitPatch.parse(raw);
  await assertOwned(userId, patch);
  await getOwned(userId, id);
  const values: Partial<typeof habits.$inferInsert> = { ...patch };
  if (archived !== undefined) values.archivedAt = archived ? new Date() : null;
  const [h] = await db.update(habits).set(values).where(and(eq(habits.id, id), eq(habits.userId, userId))).returning();
  if ("reminderTime" in patch || "schedule" in patch || "title" in patch || archived !== undefined) await syncReminder(h!, tz);
  return getHabit(userId, id, tz);
}

export async function deleteHabit(userId: string, id: string) {
  const res = await db.delete(habits).where(and(eq(habits.id, id), eq(habits.userId, userId))).returning({ id: habits.id });
  if (!res.length) throw notFound("That habit");
}

/** Ticks a day off. Up to a week back; ticking a day before the habit started moves its start back. */
export async function checkIn(userId: string, id: string, raw: unknown, tz: string) {
  const { day } = checkinInput.parse(raw);
  const h = await getOwned(userId, id);
  const today = localDay(new Date(), tz);
  if (day > today) throw new HttpError(422, "invalid", "That day hasn't happened yet.");
  if (day < addDay(today, -BACKFILL_DAYS)) throw new HttpError(422, "invalid", `Check-ins can be added up to ${BACKFILL_DAYS} days back.`);
  await db.insert(habitCheckins).values({ habitId: id, userId, day }).onConflictDoNothing();
  if (day < h.startDay) await db.update(habits).set({ startDay: day }).where(eq(habits.id, id));
  return getHabit(userId, id, tz);
}

export async function uncheck(userId: string, id: string, raw: unknown, tz: string) {
  const { day } = checkinInput.parse(raw);
  await getOwned(userId, id);
  await db.delete(habitCheckins).where(and(eq(habitCheckins.habitId, id), eq(habitCheckins.userId, userId), eq(habitCheckins.day, day)));
  return getHabit(userId, id, tz);
}

/**
 * Whether a habit's nudge for `day` is pointless because the habit is done:
 * that day for daily and weekday habits, the week's target for times-a-week ones.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function habitDoneFor(habitId: string, day: string, weekStartsOn: 0 | 1, tx: { select: typeof db.select } | any = db): Promise<boolean> {
  const [h] = await tx.select({ schedule: habits.schedule }).from(habits).where(eq(habits.id, habitId));
  if (!h) return false;
  const schedule = h.schedule as HabitSchedule;
  if (schedule.kind !== "weekly") {
    const [c] = await tx
      .select({ day: habitCheckins.day })
      .from(habitCheckins)
      .where(and(eq(habitCheckins.habitId, habitId), eq(habitCheckins.day, day)));
    return Boolean(c);
  }
  const from = weekStart(day, weekStartsOn);
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(habitCheckins)
    .where(and(eq(habitCheckins.habitId, habitId), gte(habitCheckins.day, from), sql`${habitCheckins.day} <= ${addDay(from, 6)}`));
  return (row?.n ?? 0) >= schedule.times;
}

export async function habitsForExport(userId: string) {
  const rows = await db.select().from(habits).where(eq(habits.userId, userId));
  const checkins = await db.select({ habitId: habitCheckins.habitId, day: habitCheckins.day }).from(habitCheckins).where(eq(habitCheckins.userId, userId));
  return rows.map((h) => ({ ...h, checkins: checkins.filter((c) => c.habitId === h.id).map((c) => c.day).sort() }));
}
