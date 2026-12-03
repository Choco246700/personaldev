"use client";

import { planDay, type PlannerTask } from "@lifepilot/core/planner";
import { format } from "date-fns";
import { useMemo } from "react";

const D = (h: number, m = 0) => new Date(2026, 11, 1, h, m);

const EVENTS = [
  { start: D(9), end: D(9, 30), title: "Stand-up" },
  { start: D(12, 30), end: D(13, 30), title: "Lunch with Ama" },
  { start: D(16), end: D(17), title: "Supervisor meeting" },
];
const TASKS: PlannerTask[] = [
  { id: "a", title: "Revise chapter 4", priority: 3, dueAt: D(23), estimateMinutes: 150 },
  { id: "b", title: "Pay electricity bill", priority: 1, dueAt: new Date(2026, 10, 30), estimateMinutes: 15 },
  { id: "c", title: "Email the bursary office", priority: 2, dueAt: new Date(2026, 11, 2), estimateMinutes: 30 },
  { id: "d", title: "Prepare seminar slides", priority: 2, dueAt: new Date(2026, 11, 4), estimateMinutes: 60 },
  { id: "e", title: "Sort the downloads folder", priority: 0, dueAt: null, estimateMinutes: 45, postponeCount: 3 },
];

const S = 8;
const E = 19;
const pct = (d: Date) => ((d.getHours() + d.getMinutes() / 60 - S) / (E - S)) * 100;

/** The real planner on a sample Tuesday: what it plans, what it leaves open, and why. */
export function PlanDemo() {
  const plan = useMemo(
    () => planDay(TASKS, EVENTS, { now: D(8), windowStart: D(S), windowEnd: D(E), focusBlockMinutes: 90, breakMinutes: 10, load: 0.75 }),
    [],
  );
  return (
    <div className="veil p-5 sm:p-7">
      <div className="relative h-20" role="img" aria-label="A sample day with meetings in grey, planned focus blocks in violet, and open time left blank">
        <div className="absolute inset-x-0 top-8 h-9 rounded-[10px] bg-well" />
        {EVENTS.map((e) => (
          <div key={e.title} className="absolute top-8 h-9 rounded-[8px] bg-fg/22 px-1.5 py-1" style={{ left: `${pct(e.start)}%`, width: `${pct(e.end) - pct(e.start)}%` }}>
            <span className="block truncate text-[10.5px] leading-tight text-fg-muted max-sm:hidden">{e.title}</span>
          </div>
        ))}
        {plan.blocks.map((b, i) => (
          <div
            key={i}
            className="absolute top-8 h-9 rounded-[8px] border border-aurora/50 bg-aurora/25 px-1.5 py-1"
            style={{ left: `${pct(b.start)}%`, width: `${pct(b.end) - pct(b.start)}%` }}
          >
            <span className="block truncate text-[10.5px] leading-tight font-medium max-sm:hidden">{b.title}</span>
          </div>
        ))}
        {[8, 10, 12, 14, 16, 18].map((h) => (
          <span key={h} className="absolute top-0 -translate-x-1/2 text-[11px] text-fg-faint tabular" style={{ left: `${((h - S) / (E - S)) * 100}%` }}>
            {h}:00
          </span>
        ))}
      </div>
      <ul className="mt-5 flex flex-col divide-y divide-line">
        {plan.blocks.map((b, i) => (
          <li key={i} className="flex items-baseline gap-4 py-2.5 text-[14px]">
            <span className="w-[92px] shrink-0 text-fg-muted tabular">{format(b.start, "H:mm")}–{format(b.end, "H:mm")}</span>
            <span className="min-w-0 flex-1">
              <span className="font-medium">{b.title}</span>
              {b.parts > 1 ? <span className="text-fg-faint"> part {b.part} of {b.parts}</span> : null}
              <span className="block text-[13px] text-fg-muted">{b.reason}</span>
            </span>
          </li>
        ))}
        {plan.unplanned.map((u) => (
          <li key={u.taskId} className="flex items-baseline gap-4 py-2.5 text-[14px] text-fg-muted">
            <span className="w-[92px] shrink-0 text-fg-faint">Not today</span>
            <span className="min-w-0 flex-1">
              {u.title}
              <span className="block text-[13px] text-fg-faint">{u.reason}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[13px] text-fg-muted">{plan.summary}</p>
    </div>
  );
}
