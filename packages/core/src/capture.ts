import * as chrono from "chrono-node";
import { addDays, format, startOfWeek } from "date-fns";

/**
 * Natural-language capture.
 *
 * Turns "Remind me to submit my assignment next Thursday at 9 #school !!"
 * into a structured draft. The parser never guesses silently: when a phrase
 * can mean two different things (which Thursday? 9 in the morning or the
 * evening? 03/04 as March or April?) it returns an ambiguity with options and
 * the UI asks the user to pick before saving.
 */

export type CaptureKind = "task" | "event" | "note";

export type TokenType = "date" | "tag" | "priority" | "duration" | "recurrence" | "intent";

export interface CaptureToken {
  start: number;
  end: number;
  type: TokenType;
}

export interface CaptureWhen {
  start: Date;
  end: Date | null;
  hasTime: boolean;
}

export interface CaptureOption {
  label: string;
  when: CaptureWhen;
}

export interface CaptureAmbiguity {
  id: "weekday" | "meridiem" | "numeric-date";
  phrase: string;
  question: string;
  options: CaptureOption[];
}

export interface CaptureResult {
  kind: CaptureKind;
  title: string;
  when: CaptureWhen | null;
  /** The user explicitly asked to be reminded ("remind me to…"). */
  remind: boolean;
  priority: 0 | 1 | 2 | 3;
  tags: string[];
  estimateMinutes: number | null;
  recurrence: string | null;
  recurrenceLabel: string | null;
  ambiguities: CaptureAmbiguity[];
  tokens: CaptureToken[];
}

export interface CaptureOptions {
  now?: Date;
  dateOrder?: "DMY" | "MDY";
  weekStartsOn?: 0 | 1;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const WEEKDAY_SHORT = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
const WEEKDAY_RE = "(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)";

function weekdayIndex(word: string): number {
  const w = word.toLowerCase().slice(0, 3);
  return WEEKDAYS.findIndex((d) => d.startsWith(w));
}

const EVENT_WORDS =
  /\b(meeting|meet|appointment|appt|lunch|dinner|breakfast|brunch|interview|class|lecture|seminar|tutorial|session|party|wedding|funeral|service|church|flight|exam|examination|game|match|concert|call with|date with|coffee with)\b/i;
const TASK_VERBS =
  /^(prepare|prep|study|revise|review|finish|complete|submit|send|buy|get|book|pay|write|read|plan|draft|fix|clean|email|reply|renew|apply|register|research|practise|practice)\b/i;

interface Span {
  start: number;
  end: number;
  type: TokenType;
}

class Masker {
  readonly spans: Span[] = [];
  constructor(public readonly original: string, public masked: string = original) {}

  take(start: number, end: number, type: TokenType) {
    this.spans.push({ start, end, type });
    this.masked = this.masked.slice(0, start) + " ".repeat(end - start) + this.masked.slice(end);
  }

  /** Run a global regex over the masked text, taking each match (or one capture group) as a span. */
  each(re: RegExp, type: TokenType, fn: (m: RegExpExecArray) => boolean | void, group = 0) {
    const matches = [...this.masked.matchAll(re)];
    for (const m of matches) {
      if (fn(m) === false) continue;
      const text = m[group] ?? m[0];
      const offset = m.index + (group === 0 ? 0 : m[0].indexOf(text));
      this.take(offset, offset + text.length, type);
    }
  }
}

function withTime(day: Date, from: Date | null): Date {
  const d = new Date(day);
  if (from) d.setHours(from.getHours(), from.getMinutes(), 0, 0);
  else d.setHours(0, 0, 0, 0);
  return d;
}

function nextWeekday(from: Date, dow: number, includeToday: boolean): Date {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  let diff = (dow - d.getDay() + 7) % 7;
  if (diff === 0 && !includeToday) diff = 7;
  return addDays(d, diff);
}

export function dayLabel(d: Date, now: Date): string {
  const a = new Date(d);
  a.setHours(0, 0, 0, 0);
  const b = new Date(now);
  b.setHours(0, 0, 0, 0);
  const diff = Math.round((a.getTime() - b.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff > 1 && diff < 7) return format(d, "EEEE");
  return format(d, a.getFullYear() === b.getFullYear() ? "EEE d MMM" : "EEE d MMM yyyy");
}

export function whenLabel(w: CaptureWhen, now: Date): string {
  const day = dayLabel(w.start, now);
  if (!w.hasTime) return day;
  const t = (x: Date) => format(x, x.getMinutes() === 0 ? "h a" : "h:mm a").toLowerCase();
  return w.end ? `${day}, ${t(w.start)}–${t(w.end)}` : `${day} at ${t(w.start)}`;
}

export function parseCapture(input: string, opts: CaptureOptions = {}): CaptureResult {
  const now = opts.now ?? new Date();
  const dateOrder = opts.dateOrder ?? "DMY";
  const weekStartsOn = opts.weekStartsOn ?? 1;
  const m = new Masker(input);

  let kind = "task" as CaptureKind;
  let remind = false;
  let priority: 0 | 1 | 2 | 3 = 0;
  const tags: string[] = [];
  let estimateMinutes: number | null = null;
  let recurrence: string | null = null;
  let recurrenceLabel: string | null = null;
  let recurrenceFirst: Date | null = null;
  const ambiguities: CaptureAmbiguity[] = [];

  // 1 · Intent prefixes
  m.each(/^\s*(remind me (?:to|that|about)\s+)/gi, "intent", () => {
    remind = true;
  }, 1);
  m.each(/^\s*((?:note|idea|thought)\s*:\s*)/gi, "intent", () => {
    kind = "note";
  }, 1);

  // 2 · Tags
  m.each(/(?:^|\s)(#[\p{L}\p{N}_-]+)/gu, "tag", (x) => {
    const t = x[1]!.slice(1).toLowerCase();
    if (!tags.includes(t)) tags.push(t);
  }, 1);

  // 3 · Priority
  m.each(/(?:^|\s)(!{1,3})(?=\s|$)/g, "priority", (x) => {
    priority = Math.max(priority, x[1]!.length) as 0 | 1 | 2 | 3;
  }, 1);
  m.each(/\b(p[1-3])\b/gi, "priority", (x) => {
    priority = Math.max(priority, 4 - Number(x[1]!.slice(1))) as 0 | 1 | 2 | 3;
  }, 1);
  m.each(/\b(urgent|asap|high priority)\b/gi, "priority", () => {
    priority = 3;
  }, 1);
  m.each(/\b(low priority)\b/gi, "priority", () => {
    priority = Math.max(priority, 1) as 0 | 1 | 2 | 3;
  }, 1);

  // 4 · Duration ("for 2h", "for 45 minutes", "~1.5h", "(30m)")
  const unitMinutes = (n: number, unit: string) => (/^h/i.test(unit) ? Math.round(n * 60) : Math.round(n));
  m.each(
    /(?:\bfor\s+|~\s*|\()(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)\b\)?/gi,
    "duration",
    (x) => {
      const mins = unitMinutes(Number(x[1]), x[2]!);
      if (mins < 5 || mins > 24 * 60) return false;
      estimateMinutes = mins;
    },
  );

  // 5 · Recurrence
  const rec = (rule: string, label: string, first: Date | null) => {
    recurrence = rule;
    recurrenceLabel = label;
    recurrenceFirst = first;
  };
  m.each(/\b(every\s*day|daily|each\s+day)\b/gi, "recurrence", () => rec("FREQ=DAILY", "Every day", null), 1);
  m.each(/\b(every\s+weekdays?|on\s+weekdays)\b/gi, "recurrence", () => {
    const first = [...Array(7)].map((_, i) => addDays(now, i)).find((d) => d.getDay() >= 1 && d.getDay() <= 5)!;
    rec("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "Every weekday", first);
  }, 1);
  m.each(
    new RegExp(`\\b(every\\s+(other\\s+)?${WEEKDAY_RE}(?:(?:\\s*,\\s*|\\s+and\\s+)${WEEKDAY_RE})*)\\b`, "gi"),
    "recurrence",
    (x) => {
      const days = [...x[1]!.matchAll(new RegExp(WEEKDAY_RE, "gi"))].map((d) => weekdayIndex(d[0]));
      const uniq = [...new Set(days)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      const other = Boolean(x[2]);
      const byday = uniq.map((d) => WEEKDAY_SHORT[d]).join(",");
      const names = uniq.map((d) => WEEKDAYS[d]![0]!.toUpperCase() + WEEKDAYS[d]!.slice(1));
      const first = uniq.map((d) => nextWeekday(now, d, true)).sort((a, b) => +a - +b)[0]!;
      rec(
        `FREQ=WEEKLY;${other ? "INTERVAL=2;" : ""}BYDAY=${byday}`,
        `${other ? "Every other" : "Every"} ${names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names.at(-1) : names[0]}`,
        first,
      );
    },
    1,
  );
  m.each(/\b(every\s+(\d+|other)\s+(day|week|month|year)s?)\b/gi, "recurrence", (x) => {
    const n = x[2]!.toLowerCase() === "other" ? 2 : Number(x[2]);
    if (!n || n > 99) return false;
    const unit = x[3]!.toLowerCase();
    const freq = { day: "DAILY", week: "WEEKLY", month: "MONTHLY", year: "YEARLY" }[unit]!;
    rec(`FREQ=${freq};INTERVAL=${n}`, `Every ${n} ${unit}s`, null);
  }, 1);
  m.each(/\b(every\s+week|weekly)\b/gi, "recurrence", () => rec("FREQ=WEEKLY", "Every week", null), 1);
  m.each(/\b(every\s+month|monthly)\b/gi, "recurrence", () => rec("FREQ=MONTHLY", "Every month", null), 1);
  m.each(/\b(every\s+year|yearly|annually)\b/gi, "recurrence", () => rec("FREQ=YEARLY", "Every year", null), 1);

  // 6 · Dates and times (chrono on the masked text so indices stay aligned)
  const parser = dateOrder === "DMY" ? chrono.en.GB : chrono.en.casual;
  const results = parser
    .parse(m.masked, now, { forwardDate: true })
    // "chapters 4-6" is not a date
    .filter((r) => !/^\d{1,2}-\d{1,2}$/.test(r.text.trim()) && !/^\d+$/.test(r.text.trim()));

  let when: CaptureWhen | null = null;
  const first = results[0];
  if (first) {
    m.take(first.index, first.index + first.text.length, "date");
    const s = first.start;
    const hasTime = s.isCertain("hour");
    const dayKnown = s.isCertain("day") || s.isCertain("weekday");
    let start = s.date();
    let end = first.end?.date() ?? null;

    // A time with no date on a recurring item lands on the first occurrence.
    if (!dayKnown && recurrenceFirst) {
      start = withTime(recurrenceFirst, hasTime ? start : null);
    }
    if (!hasTime) start = withTime(start, null);
    when = { start, end, hasTime };

    const text = first.text;

    // 6a · "next Thursday" — this week's Thursday or the one after?
    const nextDay = text.match(new RegExp(`\\bnext\\s+${WEEKDAY_RE}\\b`, "i"));
    if (nextDay) {
      const dow = weekdayIndex(nextDay[1]!);
      const upcoming = nextWeekday(now, dow, false);
      const weekEnd = addDays(startOfWeek(now, { weekStartsOn }), 6);
      weekEnd.setHours(23, 59, 59, 999);
      const shift = (d: Date): CaptureWhen => {
        const st = withTime(d, hasTime ? start : null);
        const en = end ? new Date(st.getTime() + (end.getTime() - start.getTime())) : null;
        return { start: st, end: en, hasTime };
      };
      if (upcoming <= weekEnd) {
        const later = addDays(upcoming, 7);
        ambiguities.push({
          id: "weekday",
          phrase: nextDay[0],
          question: `Which ${format(upcoming, "EEEE")} do you mean?`,
          options: [
            { label: `${format(upcoming, "EEE d MMM")}, this week`, when: shift(upcoming) },
            { label: `${format(later, "EEE d MMM")}, next week`, when: shift(later) },
          ],
        });
        when = shift(upcoming);
      } else {
        when = shift(upcoming);
      }
    }

    // 6b · "at 7" — morning or evening?
    const has24h = /\b(0\d|1[3-9]|2[0-3]):[0-5]\d\b/.test(text);
    const saysWhen = /\b(am|pm|a\.m\.|p\.m\.|noon|midnight|morning|evening|afternoon|tonight|night)\b/i.test(text);
    const h = when.start.getHours() % 12;
    if (hasTime && !s.isCertain("meridiem") && !has24h && !saysWhen && h >= 1 && h <= 11) {
        const am = new Date(when.start);
        am.setHours(h);
        const pm = new Date(when.start);
        pm.setHours(h + 12);
        const dur = when.end ? when.end.getTime() - when.start.getTime() : null;
        const mk = (d: Date): CaptureWhen => ({ start: d, end: dur !== null ? new Date(d.getTime() + dur) : null, hasTime: true });
        const fmt = (d: Date) => format(d, d.getMinutes() === 0 ? "h a" : "h:mm a").toLowerCase();
        // Earlier in the day is more common for 7–11, later for 1–6.
        const options = h >= 7 ? [mk(am), mk(pm)] : [mk(pm), mk(am)];
        ambiguities.push({
          id: "meridiem",
          phrase: text.trim(),
          question: `Is that ${fmt(options[0]!.start)} or ${fmt(options[1]!.start)}?`,
          options: options.map((o) => ({ label: fmt(o.start), when: o })),
        });
        when = options[0]!;
    }

    // 6c · "03/04" — 3 April or March 4?
    const numeric = text.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/);
    if (numeric) {
      const a = Number(numeric[1]);
      const b = Number(numeric[2]);
      if (a <= 12 && b <= 12 && a !== b) {
        const alt = new Date(when.start);
        // Swap day and month relative to what the parser chose.
        const day = alt.getDate();
        const month = alt.getMonth() + 1;
        alt.setMonth(day - 1, month);
        if (!numeric[3] && alt < now) alt.setFullYear(alt.getFullYear() + 1);
        const dur = when.end ? when.end.getTime() - when.start.getTime() : null;
        const altWhen: CaptureWhen = { start: alt, end: dur !== null ? new Date(alt.getTime() + dur) : null, hasTime };
        ambiguities.push({
          id: "numeric-date",
          phrase: numeric[0],
          question: `Does ${numeric[0]} mean ${format(when.start, "d MMMM")} or ${format(alt, "d MMMM")}?`,
          options: [
            { label: format(when.start, "d MMMM"), when },
            { label: format(alt, "d MMMM"), when: altWhen },
          ],
        });
      }
    }
  } else if (recurrenceFirst || recurrence) {
    when = { start: withTime(recurrenceFirst ?? now, null), end: null, hasTime: false };
  }

  // A duration on a timed item gives it an end.
  if (when && when.hasTime && !when.end && estimateMinutes && kind !== "note") {
    when = { ...when, end: new Date(when.start.getTime() + estimateMinutes * 60_000) };
    for (const a of ambiguities) {
      for (const o of a.options) {
        if (!o.when.end) o.when = { ...o.when, end: new Date(o.when.start.getTime() + estimateMinutes * 60_000) };
      }
    }
  }

  // 7 · Title: the original text minus everything we recognised.
  const spans = [...m.spans].sort((a, b) => a.start - b.start);
  let title = "";
  let cursor = 0;
  for (const s of spans) {
    if (s.start < cursor) continue;
    title += input.slice(cursor, s.start) + " ";
    cursor = s.end;
  }
  title += input.slice(cursor);
  const connector = /^(?:on|at|by|due|for|from|in|this|starting|before|until|till|to)$/i;
  let words = title.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  while (words.length > 1 && connector.test(words.at(-1)!)) words.pop();
  while (words.length > 1 && /^(?:on|at|by|due)$/i.test(words[0]!)) words.shift();
  words = words.filter((w, i, all) => !(connector.test(w) && i > 0 && connector.test(all[i - 1]!) && w === all[i - 1]));
  title = words.join(" ").replace(/\s+([,.!?;:])/g, "$1").replace(/[,;:\s]+$/, "");
  if (title) title = title[0]!.toUpperCase() + title.slice(1);

  // 8 · Kind
  if (kind !== "note" && when?.hasTime && !remind) {
    const taskLike = TASK_VERBS.test(title) && !/^call with\b/i.test(title);
    if (!taskLike && (EVENT_WORDS.test(title) || when.end)) kind = "event";
  }

  return {
    kind,
    title,
    when,
    remind,
    priority,
    tags,
    estimateMinutes,
    recurrence,
    recurrenceLabel,
    ambiguities,
    tokens: spans.map(({ start, end, type }) => ({ start, end, type })),
  };
}
