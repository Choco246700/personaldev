import { RRule } from "rrule";
import { fromWallClock, localTimeZone, wallClock } from "./time";

/**
 * Recurrence rules are stored as the RRULE body ("FREQ=WEEKLY;BYDAY=MO").
 * The anchor (DTSTART) is the item's own start or due date. Expansion happens
 * in the user's time zone so "every Monday at 9" stays at 9 on their clock,
 * whatever zone the server runs in.
 */

// rrule works on "floating" times encoded as UTC fields.
function toFloating(d: Date, tz: string) {
  const w = wallClock(d, tz);
  return new Date(Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second));
}

function fromFloating(d: Date, tz: string) {
  return fromWallClock(
    {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
    },
    tz,
  );
}

function build(rule: string, anchor: Date, tz: string) {
  const opts = RRule.parseString(rule);
  opts.dtstart = toFloating(anchor, tz);
  return new RRule(opts);
}

/** Occurrence start times between `from` and `to` (inclusive). */
export function occurrencesBetween(
  rule: string,
  anchor: Date,
  from: Date,
  to: Date,
  tz: string = localTimeZone(),
  limit = 500,
): Date[] {
  const out: Date[] = [];
  build(rule, anchor, tz).between(toFloating(from, tz), toFloating(to, tz), true, (d) => {
    out.push(fromFloating(d, tz));
    return out.length < limit;
  });
  return out;
}

/** The first occurrence strictly after `after`. */
export function nextOccurrence(rule: string, anchor: Date, after: Date, tz: string = localTimeZone()): Date | null {
  const d = build(rule, anchor, tz).after(toFloating(after, tz), false);
  return d ? fromFloating(d, tz) : null;
}

const DAY_NAMES: Record<string, string> = {
  MO: "Monday",
  TU: "Tuesday",
  WE: "Wednesday",
  TH: "Thursday",
  FR: "Friday",
  SA: "Saturday",
  SU: "Sunday",
};

export function describeRule(rule: string | null | undefined): string | null {
  if (!rule) return null;
  const parts = Object.fromEntries(rule.split(";").map((p) => p.split("=") as [string, string]));
  const n = Number(parts.INTERVAL ?? 1);
  const unit = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" }[parts.FREQ ?? ""] ?? "time";
  if (parts.FREQ === "WEEKLY" && parts.BYDAY) {
    if (parts.BYDAY === "MO,TU,WE,TH,FR" && n === 1) return "Every weekday";
    const days = parts.BYDAY.split(",").map((d) => DAY_NAMES[d] ?? d);
    const list = days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days.at(-1)}` : days[0];
    return n === 2 ? `Every other ${list}` : n > 1 ? `Every ${n} weeks on ${list}` : `Every ${list}`;
  }
  if (n === 1) return `Every ${unit}`;
  if (n === 2) return `Every other ${unit}`;
  return `Every ${n} ${unit}s`;
}

export const RECURRENCE_PRESETS = [
  { label: "Doesn't repeat", value: "" },
  { label: "Every day", value: "FREQ=DAILY" },
  { label: "Every weekday", value: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" },
  { label: "Every week", value: "FREQ=WEEKLY" },
  { label: "Every other week", value: "FREQ=WEEKLY;INTERVAL=2" },
  { label: "Every month", value: "FREQ=MONTHLY" },
  { label: "Every year", value: "FREQ=YEARLY" },
] as const;
