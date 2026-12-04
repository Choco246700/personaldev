/**
 * Habits and goals: schedules, streaks and progress. Platform-free, so the
 * web app, the API and the future mobile app agree on every number.
 *
 * Days are local calendar dates as "YYYY-MM-DD" strings: a check-in belongs
 * to the day it was made where the person was, whatever the server's zone.
 */
import { z } from "zod";
import { patchOf } from "./patch";

// ── Days ────────────────────────────────────────────────────────────────
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const dayString = z.string().regex(DAY_RE, "Use YYYY-MM-DD");

const asUtc = (day: string) => new Date(`${day}T12:00:00Z`);
export const addDay = (day: string, n: number) => {
  const d = asUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** 0 = Sunday … 6 = Saturday. */
export const weekdayOf = (day: string) => asUtc(day).getUTCDay();
/** The first day of the week `day` is in. */
export const weekStart = (day: string, weekStartsOn: 0 | 1) => addDay(day, -((weekdayOf(day) - weekStartsOn + 7) % 7));
export const daysBetween = (a: string, b: string) => Math.round((asUtc(b).getTime() - asUtc(a).getTime()) / 86_400_000);

/** Today's date where `tz` is, as "YYYY-MM-DD". */
export function localDay(now: Date, tz: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// ── Schedules ───────────────────────────────────────────────────────────
export const habitSchedule = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("daily") }),
  /** On these weekdays (0 = Sunday). */
  z.object({ kind: z.literal("days"), days: z.array(z.number().int().min(0).max(6)).min(1).max(7) }),
  /** Any days, this many times a week. */
  z.object({ kind: z.literal("weekly"), times: z.number().int().min(1).max(6) }),
]);
export type HabitSchedule = z.infer<typeof habitSchedule>;

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function describeSchedule(s: HabitSchedule, weekStartsOn: 0 | 1 = 1): string {
  if (s.kind === "daily") return "Every day";
  if (s.kind === "weekly") return s.times === 1 ? "Once a week" : `${s.times} times a week`;
  const days = [...new Set(s.days)].sort((a, b) => ((a - weekStartsOn + 7) % 7) - ((b - weekStartsOn + 7) % 7));
  if (days.length === 7) return "Every day";
  if (days.join() === "1,2,3,4,5") return "Weekdays";
  if (days.length === 2 && days.includes(0) && days.includes(6)) return "Weekends";
  return days.map((d) => DAY_NAMES[d]).join(", ");
}

/** Whether the habit is expected on `day`. A times-a-week habit can be done any day. */
export const isDueOn = (s: HabitSchedule, day: string) => s.kind !== "days" || s.days.includes(weekdayOf(day));

/** An RRULE for a reminder that matches the schedule (times-a-week habits are nudged daily until the week's target is met). */
export function scheduleRule(s: HabitSchedule): string {
  if (s.kind === "days") return `FREQ=WEEKLY;BYDAY=${[...new Set(s.days)].sort().map((d) => ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][d]).join(",")}`;
  return "FREQ=DAILY";
}

// ── Streaks ─────────────────────────────────────────────────────────────
export interface HabitStats {
  /** Current streak, in `unit`s. Today not done yet doesn't break it: the day isn't over. */
  current: number;
  best: number;
  unit: "day" | "week";
  doneToday: boolean;
  /** Share of due days (or weeks) met over the last 30 days since the habit started, 0–1; null if none were due yet. */
  rate: number | null;
  /** For times-a-week habits: check-ins so far this week, and the target. */
  week?: { done: number; target: number };
}

/**
 * @param checkins days with a check-in (any order, duplicates ignored)
 * @param startDay the day the habit started; nothing before it counts against it
 */
export function habitStats(schedule: HabitSchedule, checkins: readonly string[], today: string, startDay: string, weekStartsOn: 0 | 1 = 1): HabitStats {
  const done = new Set(checkins.filter((d) => d >= startDay && d <= today));
  const doneToday = done.has(today);

  if (schedule.kind === "weekly") {
    const target = schedule.times;
    const countIn = (ws: string) => {
      let n = 0;
      for (let i = 0; i < 7; i++) if (done.has(addDay(ws, i))) n++;
      return n;
    };
    const thisWeek = weekStart(today, weekStartsOn);
    const firstWeek = weekStart(startDay, weekStartsOn);
    // Every week from the start up to now, oldest first; the current week only counts once it's met.
    const weeks: boolean[] = [];
    for (let ws = firstWeek; ws <= thisWeek; ws = addDay(ws, 7)) weeks.push(countIn(ws) >= target);
    const currentMet = weeks.at(-1) ?? false;
    const settled = currentMet ? weeks : weeks.slice(0, -1);
    let current = 0;
    for (let i = settled.length - 1; i >= 0 && settled[i]; i--) current++;
    let best = 0;
    let run = 0;
    for (const met of settled) best = Math.max(best, (run = met ? run + 1 : 0));
    const recent = settled.slice(-4); // about 30 days
    return {
      current,
      best,
      unit: "week",
      doneToday,
      rate: recent.length ? recent.filter(Boolean).length / recent.length : null,
      week: { done: countIn(thisWeek), target },
    };
  }

  // Daily or set weekdays: walk back over due days.
  let current = 0;
  for (let day = doneToday ? today : addDay(today, -1); day >= startDay; day = addDay(day, -1)) {
    if (!isDueOn(schedule, day)) continue;
    if (!done.has(day)) break;
    current++;
  }
  let best = 0;
  let run = 0;
  for (let day = startDay; day <= today; day = addDay(day, 1)) {
    if (!isDueOn(schedule, day)) continue;
    if (done.has(day)) best = Math.max(best, ++run);
    else if (day !== today) run = 0;
  }
  let due = 0;
  let met = 0;
  const from = daysBetween(startDay, today) > 29 ? addDay(today, -29) : startDay;
  for (let day = from; day <= today; day = addDay(day, 1)) {
    if (!isDueOn(schedule, day)) continue;
    if (day === today && !doneToday) continue; // today isn't over
    due++;
    if (done.has(day)) met++;
  }
  return { current, best, unit: "day", doneToday, rate: due ? met / due : null };
}

// ── Inputs ──────────────────────────────────────────────────────────────
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const habitInput = z.object({
  title: z.string().trim().min(1, "Give the habit a name").max(120),
  notes: z.string().max(2000).nullish(),
  areaId: z.uuid().nullish(),
  goalId: z.uuid().nullish(),
  schedule: habitSchedule,
  /** A daily nudge at this time, only on days it isn't done yet. */
  reminderTime: hhmm.nullish(),
});
export const habitPatch = patchOf(habitInput).extend({ archived: z.boolean().optional() });
export type HabitInput = z.input<typeof habitInput>;
export type HabitPatch = z.input<typeof habitPatch>;
export const checkinInput = z.object({ day: dayString });

export const GOAL_STATUSES = ["active", "done", "dropped"] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const goalMeasure = z
  .object({
    unit: z.string().trim().min(1).max(24),
    start: z.number().finite(),
    target: z.number().finite(),
  })
  .refine((m) => m.start !== m.target, { message: "The target has to differ from where you start", path: ["target"] });

export const goalInput = z.object({
  title: z.string().trim().min(1, "Give the goal a name").max(160),
  why: z.string().max(2000).nullish(),
  areaId: z.uuid().nullish(),
  targetDate: dayString.nullish(),
  /** A number to move, such as "GH₵ 0 → 5,000" or "82 kg → 75 kg". */
  measure: goalMeasure.nullish(),
});
export const goalPatch = patchOf(goalInput).extend({ status: z.enum(GOAL_STATUSES).optional() });
export type GoalInput = z.input<typeof goalInput>;
export type GoalPatch = z.input<typeof goalPatch>;

export const milestoneInput = z.object({ title: z.string().trim().min(1).max(160), dueDate: dayString.nullish() });
export const milestonePatch = patchOf(milestoneInput).extend({ done: z.boolean().optional() });
export const goalEntryInput = z.object({ value: z.number().finite(), note: z.string().max(280).nullish() });

// ── Goal progress ───────────────────────────────────────────────────────
export interface GoalProgressInput {
  measure?: { start: number; target: number } | null;
  current?: number | null;
  milestones: { done: boolean }[];
  tasks: { done: boolean }[];
}

/**
 * 0–1, or null when there's nothing to measure yet. A measurable goal follows
 * its number (works for going down too, e.g. 82 → 75 kg); otherwise it's the
 * share of milestones and linked tasks done.
 */
export function goalProgress(g: GoalProgressInput): number | null {
  if (g.measure) {
    const cur = g.current ?? g.measure.start;
    return Math.min(1, Math.max(0, (cur - g.measure.start) / (g.measure.target - g.measure.start)));
  }
  const items = [...g.milestones, ...g.tasks];
  if (!items.length) return null;
  return items.filter((i) => i.done).length / items.length;
}

/**
 * Whether a goal with a target date is keeping pace: progress against the
 * share of time gone since it started. "ahead" / "on track" within 10 points,
 * "behind" otherwise; null without a date or progress.
 */
export function goalPace(progress: number | null, startedOn: string, targetDate: string | null | undefined, today: string): "ahead" | "on_track" | "behind" | "overdue" | null {
  if (progress === null || !targetDate) return null;
  if (progress >= 1) return "ahead";
  if (today > targetDate) return "overdue";
  const span = daysBetween(startedOn, targetDate);
  if (span <= 0) return null;
  const elapsed = Math.min(1, Math.max(0, daysBetween(startedOn, today) / span));
  const diff = progress - elapsed;
  return diff > 0.1 ? "ahead" : diff < -0.1 ? "behind" : "on_track";
}
