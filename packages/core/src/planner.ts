/**
 * Realistic day planning.
 *
 * Deterministic and explainable: it works without AI, and every block it
 * proposes carries a plain-language reason. It deliberately leaves part of the
 * free time unplanned (`load`) instead of filling every minute, adds breaks
 * after focus blocks, keeps a buffer around fixed commitments and splits long
 * tasks into focus-sized chunks.
 */

export interface PlannerEvent {
  start: Date;
  end: Date;
  title?: string;
}

export interface PlannerTask {
  id: string;
  title: string;
  priority: 0 | 1 | 2 | 3;
  dueAt: Date | null;
  estimateMinutes: number | null;
  postponeCount?: number;
}

export interface PlannerOptions {
  now: Date;
  /** Planning window for the day (already resolved to absolute times). */
  windowStart: Date;
  windowEnd: Date;
  focusBlockMinutes?: number;
  breakMinutes?: number;
  /** Fraction of free time that may be planned. */
  load?: number;
  /** Buffer kept before and after fixed events. */
  bufferMinutes?: number;
  defaultEstimateMinutes?: number;
  minBlockMinutes?: number;
}

export interface PlannedBlock {
  taskId: string;
  title: string;
  start: Date;
  end: Date;
  /** 1-based index when a task is split across several blocks. */
  part: number;
  parts: number;
  reason: string;
  estimated: boolean;
}

export interface UnplannedTask {
  taskId: string;
  title: string;
  reason: string;
}

export interface DayPlan {
  blocks: PlannedBlock[];
  unplanned: UnplannedTask[];
  freeMinutes: number;
  plannedMinutes: number;
  openMinutes: number;
  summary: string;
}

interface Interval {
  start: number;
  end: number;
}

const MIN = 60_000;

function subtract(free: Interval[], busy: Interval): Interval[] {
  const out: Interval[] = [];
  for (const f of free) {
    if (busy.end <= f.start || busy.start >= f.end) {
      out.push(f);
      continue;
    }
    if (busy.start > f.start) out.push({ start: f.start, end: busy.start });
    if (busy.end < f.end) out.push({ start: busy.end, end: f.end });
  }
  return out;
}

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function daysBetween(a: Date, b: Date) {
  return Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / 86_400_000);
}

export function scoreTask(t: PlannerTask, now: Date): { score: number; reason: string } {
  let score = t.priority * 10;
  const parts: string[] = [];
  if (t.priority === 3) parts.push("high priority");
  else if (t.priority === 2) parts.push("medium priority");

  if (t.dueAt) {
    const days = daysBetween(t.dueAt, now);
    if (days < 0) {
      score += 50 + Math.min(-days, 14);
      parts.unshift(days === -1 ? "overdue since yesterday" : `overdue by ${-days} days`);
    } else if (days === 0) {
      score += 40;
      parts.unshift("due today");
    } else if (days === 1) {
      score += 25;
      parts.unshift("due tomorrow");
    } else if (days <= 3) {
      score += 15;
      parts.unshift(`due in ${days} days`);
    } else if (days <= 7) {
      score += 5;
    }
  }
  const postponed = t.postponeCount ?? 0;
  if (postponed >= 2) {
    score += Math.min(postponed * 3, 15);
    parts.push(`postponed ${postponed} times`);
  }
  const reason = parts.length ? parts[0]![0]!.toUpperCase() + parts.join(", ").slice(1) : "Next on your list";
  return { score, reason };
}

export function planDay(tasks: PlannerTask[], events: PlannerEvent[], opts: PlannerOptions): DayPlan {
  const focus = opts.focusBlockMinutes ?? 90;
  const brk = opts.breakMinutes ?? 10;
  const load = opts.load ?? 0.75;
  const buffer = opts.bufferMinutes ?? 10;
  const defaultEstimate = opts.defaultEstimateMinutes ?? 30;
  const minBlock = opts.minBlockMinutes ?? 15;

  // Round "now" up to the next 5 minutes.
  const nowRounded = Math.ceil(opts.now.getTime() / (5 * MIN)) * 5 * MIN;
  const winStart = Math.max(opts.windowStart.getTime(), nowRounded);
  const winEnd = opts.windowEnd.getTime();

  let free: Interval[] = winStart < winEnd ? [{ start: winStart, end: winEnd }] : [];
  for (const e of events) {
    free = subtract(free, { start: e.start.getTime() - buffer * MIN, end: e.end.getTime() + buffer * MIN });
  }
  free = free.filter((f) => f.end - f.start >= minBlock * MIN);
  const freeMinutes = Math.round(free.reduce((s, f) => s + (f.end - f.start), 0) / MIN);
  const budget = Math.floor(freeMinutes * load);

  const ranked = tasks
    .map((t) => ({ t, ...scoreTask(t, opts.now) }))
    .sort((a, b) => b.score - a.score || (a.t.estimateMinutes ?? defaultEstimate) - (b.t.estimateMinutes ?? defaultEstimate));

  const blocks: PlannedBlock[] = [];
  const unplanned: UnplannedTask[] = [];
  let planned = 0;

  for (const { t, reason } of ranked) {
    const estimate = t.estimateMinutes ?? defaultEstimate;
    if (planned + estimate > budget) {
      unplanned.push({
        taskId: t.id,
        title: t.title,
        reason:
          planned === 0 && estimate > budget
            ? `Needs about ${fmtMinutes(estimate)}, more than today's open time allows`
            : "Today is full enough. Move it to another day",
      });
      continue;
    }
    const chunks: number[] = [];
    let left = estimate;
    while (left > 0) {
      const c = Math.min(focus, left);
      chunks.push(c);
      left -= c;
    }
    // Try to place every chunk; roll back if the task doesn't fit.
    const snapshot = free.map((f) => ({ ...f }));
    const placed: PlannedBlock[] = [];
    let ok = true;
    for (const [i, c] of chunks.entries()) {
      const slot = free.findIndex((f) => f.end - f.start >= c * MIN);
      if (slot === -1) {
        ok = false;
        break;
      }
      const f = free[slot]!;
      const start = f.start;
      const end = start + c * MIN;
      placed.push({
        taskId: t.id,
        title: t.title,
        start: new Date(start),
        end: new Date(end),
        part: i + 1,
        parts: chunks.length,
        reason,
        estimated: t.estimateMinutes == null,
      });
      const consumedTo = Math.min(end + brk * MIN, f.end);
      free[slot] = { start: consumedTo, end: f.end };
      free = free.filter((x) => x.end - x.start >= minBlock * MIN);
    }
    if (!ok) {
      free = snapshot;
      unplanned.push({ taskId: t.id, title: t.title, reason: "No free stretch long enough today" });
      continue;
    }
    blocks.push(...placed);
    planned += estimate;
  }

  blocks.sort((a, b) => a.start.getTime() - b.start.getTime());
  const openMinutes = Math.max(0, freeMinutes - planned);

  let summary: string;
  if (freeMinutes === 0) summary = "There's no open time left today. Rest, or plan tomorrow.";
  else if (blocks.length === 0 && tasks.length === 0) summary = `You have ${fmtMinutes(freeMinutes)} open and nothing waiting. Enjoy it.`;
  else if (blocks.length === 0) summary = "None of your tasks fit in today's open time.";
  else
    summary = `${blocks.length === 1 ? "One block" : `${blocks.length} blocks`} covering ${fmtMinutes(planned)}, with ${fmtMinutes(openMinutes)} left open for breaks and the unexpected.`;

  return { blocks, unplanned, freeMinutes, plannedMinutes: planned, openMinutes, summary };
}

export function fmtMinutes(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
