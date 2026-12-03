"use client";

import { hourOf } from "@lifepilot/core/sky";
import { format } from "date-fns";
import { useEffect, useMemo, useRef, useState } from "react";
import { FlightPath, type Waypoint } from "@/components/sky/flight-path";
import { useSky } from "@/components/sky/sky-provider";
import { useMounted } from "@/lib/use-mounted";

const START = 5;
const END = 23;

const DEMO: { h: number; m?: number; dur?: number; title: string; where?: string; kind: Waypoint["kind"] }[] = [
  { h: 6, m: 30, dur: 45, title: "Morning run", kind: "event" },
  { h: 9, dur: 15, title: "Stand-up", kind: "event" },
  { h: 9, m: 30, dur: 120, title: "Thesis, chapter 3", kind: "focus" },
  { h: 13, dur: 60, title: "Lunch with Ama", where: "Osu", kind: "event" },
  { h: 15, title: "Pay electricity bill", kind: "task" },
  { h: 16, dur: 60, title: "Supervisor meeting", kind: "event" },
  { h: 18, m: 30, dur: 60, title: "Choir practice", kind: "event" },
  { h: 21, m: 30, title: "Read 20 pages", kind: "reminder" },
];

const at = (base: Date, h: number, m = 0) => {
  const d = new Date(base);
  d.setHours(h, m, 0, 0);
  return d;
};

/**
 * The hero's sample day. Drag the sun (or use the arrow keys) and the whole
 * page's sky follows. On load, the sun rises from dawn to the visitor's time.
 */
export function HeroSky() {
  const mounted = useMounted();
  if (!mounted) return <div className="h-[230px]" aria-hidden />;
  return <HeroSkyLive />;
}

function HeroSkyLive() {
  const { preview } = useSky();
  const base = useMemo(() => new Date(), []);
  const liveHour = Math.min(END - 0.25, Math.max(START + 0.25, hourOf(base)));
  const [hour, setHour] = useState(START + 0.2);
  const [touched, setTouched] = useState(false);
  const raf = useRef(0);

  const waypoints = useMemo<Waypoint[]>(
    () =>
      DEMO.map((d, i) => {
        const s = at(base, d.h, d.m);
        return { id: `d${i}`, title: d.title, start: s, end: d.dur ? new Date(s.getTime() + d.dur * 60_000) : null, kind: d.kind };
      }),
    [base],
  );

  // Sunrise on load: sweep from dawn to now, carrying the page's sky along.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setHour(liveHour);
      return;
    }
    const t0 = performance.now();
    const from = START + 0.2;
    const dur = 2600;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      const h = from + (liveHour - from) * e;
      setHour(h);
      preview(h);
      if (k < 1) raf.current = requestAnimationFrame(step);
      else preview(null);
    };
    const delay = setTimeout(() => (raf.current = requestAnimationFrame(step)), 350);
    return () => {
      clearTimeout(delay);
      cancelAnimationFrame(raf.current);
      preview(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scrub = (h: number) => {
    cancelAnimationFrame(raf.current);
    setTouched(true);
    setHour(h);
    preview(h);
  };
  const reset = () => {
    setTouched(false);
    setHour(liveHour);
    preview(null);
  };

  const now = at(base, Math.floor(hour), Math.round((hour % 1) * 60));
  const current = waypoints.find((w) => w.start <= now && (w.end ?? w.start) > now);
  const next = waypoints.find((w) => w.start > now);
  const caption = current
    ? { lead: "Now", text: current.title, where: DEMO[Number(current.id.slice(1))]?.where }
    : next
      ? { lead: `Next, at ${format(next.start, "H:mm")}`, text: next.title, where: DEMO[Number(next.id.slice(1))]?.where }
      : { lead: "Day's done", text: "Nothing left. Rest well.", where: undefined };

  return (
    <div className="relative">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-1 text-[14px]">
        <p aria-live="polite" className="min-h-6">
          <span className="text-fg-muted">{caption.lead}: </span>
          <span className="font-medium">{caption.text}</span>
          {caption.where ? <span className="text-fg-muted">, {caption.where}</span> : null}
        </p>
        <p className="text-fg-faint">
          {touched ? (
            <button type="button" onClick={reset} className="underline decoration-dotted underline-offset-4 hover:text-fg">
              Back to your time
            </button>
          ) : (
            "Drag the sun through a sample day"
          )}
        </p>
      </div>
      <div className="relative rounded-[22px] outline-offset-4 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-[var(--accent)]">
        <FlightPath dayStart={at(base, START)} dayEnd={at(base, END)} now={now} waypoints={waypoints} animate={false} />
        <input
          type="range"
          min={START}
          max={END}
          step={1 / 12}
          value={hour}
          onChange={(e) => scrub(Number(e.target.value))}
          aria-label="Move through the sample day"
          aria-valuetext={format(now, "H:mm")}
          className="absolute inset-x-0 top-0 h-[78%] w-full cursor-grab opacity-0 active:cursor-grabbing"
        />
      </div>
    </div>
  );
}
