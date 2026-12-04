/**
 * Time-zone arithmetic without a dependency.
 *
 * The server must reason about "today" and recurring times in the *user's*
 * zone, not its own. These helpers convert between instants and wall-clock
 * fields in an IANA zone using Intl.
 */

export interface WallClock {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    formatter(tz);
    return true;
  } catch {
    return false;
  }
}

export function wallClock(date: Date, tz: string): WallClock {
  const parts = formatter(tz).formatToParts(date);
  const get = (t: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

function offsetMs(date: Date, tz: string): number {
  const w = wallClock(date, tz);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The instant at which the wall clock in `tz` shows the given fields. */
export function fromWallClock(w: Partial<WallClock> & Pick<WallClock, "year" | "month" | "day">, tz: string): Date {
  const guess = Date.UTC(w.year, w.month - 1, w.day, w.hour ?? 0, w.minute ?? 0, w.second ?? 0);
  const first = offsetMs(new Date(guess), tz);
  let result = guess - first;
  const second = offsetMs(new Date(result), tz);
  if (second !== first) result = guess - second;
  return new Date(result);
}

export function startOfDayIn(date: Date, tz: string): Date {
  const w = wallClock(date, tz);
  return fromWallClock({ year: w.year, month: w.month, day: w.day }, tz);
}

/** [start, end) of the day containing `date` in `tz`, optionally spanning several days. */
export function dayRangeIn(date: Date, tz: string, days = 1): [Date, Date] {
  const w = wallClock(date, tz);
  const start = fromWallClock({ year: w.year, month: w.month, day: w.day }, tz);
  const end = fromWallClock({ year: w.year, month: w.month, day: w.day + days }, tz);
  return [start, end];
}

/** An "HH:MM" time on the day containing `date`, in `tz`. */
export function atTimeIn(date: Date, hhmm: string, tz: string): Date {
  const w = wallClock(date, tz);
  const [h, m] = hhmm.split(":").map(Number);
  return fromWallClock({ year: w.year, month: w.month, day: w.day, hour: h ?? 0, minute: m ?? 0 }, tz);
}

export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/**
 * If `now` falls inside the quiet hours (local "HH:MM" to "HH:MM", which may
 * wrap past midnight), the moment they end. Otherwise null.
 */
export function quietUntil(now: Date, tz: string, start: string | null | undefined, end: string | null | undefined): Date | null {
  if (!start || !end || start === end) return null;
  const toMin = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return (h ?? 0) * 60 + (m ?? 0);
  };
  const w = wallClock(now, tz);
  const cur = w.hour * 60 + w.minute;
  const s = toMin(start);
  const e = toMin(end);
  const inside = s < e ? cur >= s && cur < e : cur >= s || cur < e;
  if (!inside) return null;
  // Ends later today, or (for a window that wraps past midnight, entered in the evening) tomorrow.
  const endsTomorrow = s > e && cur >= s;
  const [eh, em] = end.split(":").map(Number);
  return fromWallClock({ year: w.year, month: w.month, day: w.day + (endsTomorrow ? 1 : 0), hour: eh ?? 0, minute: em ?? 0 }, tz);
}
