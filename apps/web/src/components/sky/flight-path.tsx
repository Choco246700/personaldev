"use client";

import { format } from "date-fns";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";

export interface Waypoint {
  id: string;
  title: string;
  start: Date;
  end?: Date | null;
  kind: "event" | "focus" | "task" | "reminder";
  color?: string;
}

interface Props {
  dayStart: Date;
  dayEnd: Date;
  now: Date;
  waypoints: Waypoint[];
  onSelect?: (w: Waypoint) => void;
  /** Draw the arc and raise the sun on mount. */
  animate?: boolean;
  className?: string;
  /** Compact: fewer labels, shorter arc. */
  compact?: boolean;
  /** How times are written on labels and the scale. Defaults to "9:30". */
  formatTime?: (d: Date) => string;
  /** Accessible description of the arc. */
  label?: string;
}

const fmt = (d: Date) => format(d, d.getMinutes() === 0 ? "H:00" : "H:mm");

/**
 * The day as a flight path: a sun-arc from the start of the day to its end.
 * Elapsed time is drawn solid, the rest dashed. Events and focus blocks sit
 * on the arc as segments; the sun marks now.
 */
export function FlightPath({ dayStart, dayEnd, now, waypoints, onSelect, animate = true, className, compact, formatTime = fmt, label }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const gid = useId().replace(/:/g, "");

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const span = dayEnd.getTime() - dayStart.getTime();
  const tOf = (d: Date) => Math.min(1, Math.max(0, (d.getTime() - dayStart.getTime()) / span));
  const nowT = tOf(now);

  // Raise the sun from the horizon to now on first paint.
  const [progress, setProgress] = useState(animate ? 0 : nowT);
  useEffect(() => {
    if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setProgress(nowT);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const dur = 1500;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 4);
      setProgress(nowT * eased);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // Only on mount: later ticks move the sun without replaying.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const settled = useRef(false);
  useEffect(() => {
    if (progress >= nowT - 0.0001) settled.current = true;
    if (settled.current) setProgress(nowT);
  }, [nowT, progress]);

  const H = compact ? Math.max(130, Math.min(190, w * 0.24)) : Math.max(170, Math.min(270, w * 0.3));
  const padX = compact ? 18 : 28;
  const base = H - (compact ? 30 : 38);
  const amp = base - (compact ? 34 : 56);
  const pt = (t: number) => ({ x: padX + t * (w - padX * 2), y: base - amp * Math.sin(Math.PI * t) });
  const pathFor = (a: number, b: number, steps = 64) => {
    let d = "";
    for (let i = 0; i <= steps; i++) {
      const p = pt(a + ((b - a) * i) / steps);
      d += `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }
    return d;
  };

  const items = useMemo(
    () =>
      waypoints
        .filter((x) => x.start < dayEnd && (x.end ?? x.start) >= dayStart)
        .sort((a, b) => a.start.getTime() - b.start.getTime()),
    [waypoints, dayStart, dayEnd],
  );

  // Label placement: try above and below the arc at two heights and keep the
  // first spot whose box doesn't overlap a label already placed.
  const LABEL_W = 150;
  const LABEL_H = 34;
  const labels = useMemo(() => {
    if (!w) return [];
    const nextUp = items.find((i) => (i.end ?? i.start) >= now);
    const current = items.find((i) => i.start <= now && (i.end ?? i.start) >= now);
    // On narrow screens, label only what's happening now and what's next.
    const pool = w < 560 ? items.filter((i) => i === nextUp || i === current || items.indexOf(i) === items.indexOf(nextUp!) + 1) : items;
    const placed: { x: number; y: number }[] = [];
    const overlaps = (x: number, y: number) => placed.some((r) => Math.abs(r.x - x) < LABEL_W && Math.abs(r.y - y) < LABEL_H);
    // Does the arc pass through the box? Sample its height across the box's width.
    const crossesArc = (x: number, y: number) => {
      for (let sx = x; sx <= x + LABEL_W; sx += 6) {
        const t = Math.min(1, Math.max(0, (sx - padX) / (w - padX * 2)));
        const ay = base - amp * Math.sin(Math.PI * t);
        if (ay > y - 5 && ay < y + LABEL_H + 5) return true;
      }
      return false;
    };
    const SLOTS = ["a0", "b0", "a1", "b1", "a2", "b2"] as const;
    return pool.flatMap((it) => {
      const p = pt(tOf(it.start));
      const left = Math.min(Math.max(p.x - 10, 0), w - LABEL_W);
      const candidates = SLOTS.flatMap((slot) => {
        const level = Number(slot[1]);
        const top = slot[0] === "a" ? p.y - (14 + level * 34) - LABEL_H : p.y + 14 + level * 34;
        // Stay inside the drawing and clear of the horizon line.
        if (top < -8 || top + LABEL_H > base - 4) return [];
        return overlaps(left, top) ? [] : [{ top, level }];
      });
      // Prefer a spot clear of the arc; otherwise take the nearest free one.
      const pick = candidates.find((c) => !crossesArc(left, c.top)) ?? candidates[0];
      if (!pick) return [];
      placed.push({ x: left, y: pick.top });
      return [{ it, left, top: pick.top, next: it === nextUp, level: pick.level }];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, w, H, now]);

  const sun = pt(progress);
  const nearNow = (dx: number) => Math.abs(dx) < 44 && sun.y > base - 26;
  const past = (it: Waypoint) => (it.end ?? it.start) < now;

  return (
    <div ref={wrap} className={cn("relative w-full select-none", className)} style={{ height: H }} role={label ? "group" : undefined} aria-label={label}>
      {w > 0 && (
        <>
          <svg width={w} height={H} className="absolute inset-0 overflow-visible" aria-hidden>
            <defs>
              <linearGradient id={`${gid}-trail`} x1="0" x2="1">
                <stop offset="0" stopColor="var(--color-flight)" stopOpacity="0.35" />
                <stop offset="1" stopColor="var(--color-aurora)" />
              </linearGradient>
              <radialGradient id={`${gid}-sun`}>
                <stop offset="0" stopColor="#FFE3BF" />
                <stop offset="0.55" stopColor="var(--color-sun)" />
                <stop offset="1" stopColor="var(--color-sun-deep)" />
              </radialGradient>
              <filter id={`${gid}-glow`} x="-200%" y="-200%" width="500%" height="500%">
                <feGaussianBlur stdDeviation="10" />
              </filter>
            </defs>

            {/* Horizon */}
            <line x1={padX - 10} x2={w - padX + 10} y1={base} y2={base} stroke="var(--line-strong)" strokeWidth="1" />

            {/* Remaining day */}
            <path d={pathFor(progress, 1)} fill="none" stroke="var(--line-strong)" strokeWidth="1.5" strokeDasharray="2 6" strokeLinecap="round" />
            {/* Elapsed */}
            {progress > 0.002 && (
              <path d={pathFor(0, progress)} fill="none" stroke={`url(#${gid}-trail)`} strokeWidth="2.5" strokeLinecap="round" />
            )}

            {/* Blocks on the arc */}
            {items
              .filter((it) => it.end && it.end.getTime() - it.start.getTime() >= 10 * 60_000)
              .map((it) => (
                <path
                  key={`seg-${it.id}`}
                  d={pathFor(tOf(it.start), tOf(it.end!), 24)}
                  fill="none"
                  stroke={it.color ?? (it.kind === "focus" ? "var(--color-aurora)" : "var(--color-flight)")}
                  strokeOpacity={past(it) ? 0.35 : it.kind === "focus" ? 0.55 : 0.85}
                  strokeWidth={compact ? 7 : 9}
                  strokeLinecap="round"
                />
              ))}

            {/* Waypoint dots */}
            {items.map((it) => {
              const p = pt(tOf(it.start));
              const color = it.color ?? (it.kind === "focus" ? "var(--color-aurora)" : it.kind === "event" ? "var(--color-flight)" : "var(--fg-muted)");
              return (
                <circle
                  key={`dot-${it.id}`}
                  cx={p.x}
                  cy={p.y}
                  r={it.kind === "task" || it.kind === "reminder" ? 3.5 : 4.5}
                  fill={past(it) ? "var(--veil)" : color}
                  stroke={color}
                  strokeWidth="1.75"
                />
              );
            })}

            {/* Sun */}
            <g transform={`translate(${sun.x},${sun.y})`}>
              <circle r="26" fill="var(--color-sun)" opacity="0.55" filter={`url(#${gid}-glow)`} />
              <circle r="9" fill="var(--color-sun)" style={{ transformBox: "fill-box", transformOrigin: "center", animation: "pulse-now 3.2s ease-out infinite" }} />
              <circle r="8" fill={`url(#${gid}-sun)`} stroke="white" strokeOpacity="0.85" strokeWidth="1.5" />
            </g>
          </svg>

          {/* Time scale */}
          <div className="pointer-events-none absolute inset-x-0 flex justify-between text-[11px] text-fg-faint tabular" style={{ top: base + 8, paddingInline: padX - 8 }}>
            {/* A scale mark steps aside when the "now" time, low on the arc, would sit on it. */}
            <span className={cn(nearNow(sun.x - padX) && "invisible")}>{formatTime(dayStart)}</span>
            <span className={cn(nearNow(sun.x - w / 2) && "invisible")}>{formatTime(new Date((dayStart.getTime() + dayEnd.getTime()) / 2))}</span>
            <span className={cn(nearNow(sun.x - (w - padX)) && "invisible")}>{formatTime(dayEnd)}</span>
          </div>

          {/* Now label */}
          <div
            className="pointer-events-none absolute -translate-x-1/2 text-[11px] font-semibold text-[color-mix(in_oklab,var(--color-sun-deep)_80%,var(--fg))] tabular transition-opacity"
            style={{ left: sun.x, top: sun.y + 16, opacity: progress >= nowT - 0.001 ? 1 : 0 }}
          >
            {formatTime(now)}
          </div>

          {/* Labels */}
          {labels.map(({ it, left, top, next, level }) => (
            <button
              key={`lbl-${it.id}`}
              type="button"
              onClick={() => onSelect?.(it)}
              tabIndex={onSelect ? 0 : -1}
              className={cn(
                "group absolute flex max-w-[150px] flex-col rounded-lg px-1.5 py-0.5 text-left transition-colors hover:bg-well focus-visible:bg-well",
                compact && !next && level > 0 && "max-sm:hidden",
                past(it) && "opacity-55",
              )}
              style={{ left, top }}
            >
              <span className="truncate text-[13px] leading-tight font-medium text-fg">{it.title}</span>
              <span className="text-[11px] text-fg-faint tabular">
                {formatTime(it.start)}
                {it.end && it.end.getTime() !== it.start.getTime() ? `–${formatTime(it.end)}` : ""}
                {next ? <span className="ml-1.5 text-accent">next</span> : null}
              </span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
