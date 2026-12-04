"use client";

import { addDay } from "@lifepilot/core/habits";
import { monthRange } from "@lifepilot/core/money";
import { format, parseISO } from "date-fns";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MoneySummaryDTO } from "@/lib/types";
import { money } from "./money-ui";

const H = 200;

/** Rounds up to a round number (1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6 or 8 times a power of ten), so axis labels read cleanly. */
function niceCeil(v: number) {
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * p >= v) ?? 10) * p;
}
const PAD = { top: 18, right: 64, bottom: 26, left: 52 };

/**
 * Spending so far this month, day by day, against an even pace toward the
 * month's total budget. The line is one series; the dashed pace line only
 * appears when budgets are set. Hover (or arrow keys) reads any day.
 */
export function SpendChart({ summary }: { summary: MoneySummaryDTO }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { currency } = summary;
  const [first, last] = monthRange(summary.month);
  const n = Number(last.slice(8));
  const budget = summary.budget;
  // Days that have happened: the whole month in the past, up to today in the current one, none in the future.
  const shown = summary.today >= last ? n : summary.today < first ? 0 : Number(summary.today.slice(8));

  const series = useMemo(() => {
    // With budgets, the line follows spending in budgeted categories, so it compares like with like.
    const byDay = new Map(summary.days.map((d) => [d.day, budget ? d.budgeted : d.spent]));
    const out: { day: string; spent: number; total: number }[] = [];
    let total = 0;
    for (let i = 0; i < n; i++) {
      const day = addDay(first, i);
      const spent = byDay.get(day) ?? 0;
      total += spent;
      out.push({ day, spent, total });
    }
    return out;
  }, [summary.days, first, n, budget]);

  const top = niceCeil(Math.max(budget, series[shown - 1]?.total ?? 0, 1) * 1.04);
  const iw = width - PAD.left - PAD.right;
  const ih = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n === 1 ? 0 : (i / (n - 1)) * iw);
  const y = (v: number) => PAD.top + ih - (v / top) * ih;
  const pace = (i: number) => (budget * (i + 1)) / n;

  const line = series
    .slice(0, shown)
    .map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.total).toFixed(1)}`)
    .join("");
  const area = shown ? `${line}L${x(shown - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z` : "";
  const ticks = [0, 0.5, 1].map((f) => f * top);
  const xTicks = [1, 8, 15, 22, n].filter((d, i, a) => a.indexOf(d) === i && d <= n);
  const end = shown ? series[shown - 1]! : null;
  const h = hover !== null ? series[hover] : null;

  function pick(clientX: number) {
    const r = wrap.current!.getBoundingClientRect();
    const i = Math.round(((clientX - r.left - PAD.left) / iw) * (n - 1));
    setHover(Math.min(Math.max(i, 0), Math.max(shown - 1, 0)));
  }

  return (
    <figure className="relative" aria-label={`Spending in ${format(parseISO(first), "MMMM yyyy")}`}>
      {budget ? (
        <figcaption className="mb-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-fg-muted">
          <span className="inline-flex items-center gap-2">
            <span className="h-[2px] w-5 rounded-full bg-flight" />
            Spent in budgeted categories
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-5 border-t-2 border-dashed border-fg-faint" />
            Even pace to {money(budget, currency)} by the month's end
          </span>
        </figcaption>
      ) : (
        <figcaption className="sr-only">Spending so far</figcaption>
      )}
      <div
        ref={wrap}
        className="relative touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-[12px]"
        tabIndex={shown ? 0 : -1}
        onPointerMove={(e) => shown && pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (!shown) return;
          if (e.key === "ArrowLeft") setHover((v) => Math.max(0, (v ?? shown - 1) - 1));
          else if (e.key === "ArrowRight") setHover((v) => Math.min(shown - 1, (v ?? -1) + 1));
          else return;
          e.preventDefault();
        }}
        aria-hidden={false}
        role="img"
        aria-label={end ? `${money(end.total, currency)} spent by ${format(parseISO(end.day), "d MMMM")}${budget ? ` in budgeted categories, of ${money(budget, currency)}` : ""}. Use the arrow keys to read each day.` : "No spending yet"}
      >
        <svg width={width} height={H} className="block overflow-visible" aria-hidden>
          <defs>
            <linearGradient id="spend-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--color-flight)" stopOpacity="0.18" />
              <stop offset="1" stopColor="var(--color-flight)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={PAD.left + iw} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-fg-faint text-[11px] tabular">
                {money(Math.round(t), currency, { compact: true })}
              </text>
            </g>
          ))}
          {xTicks.map((d) => (
            <text key={d} x={x(d - 1)} y={H - 6} textAnchor="middle" className="fill-fg-faint text-[11px] tabular">
              {d}
            </text>
          ))}
          {budget ? (
            <>
              <line x1={x(0)} y1={y(pace(0))} x2={x(n - 1)} y2={y(budget)} stroke="var(--fg-faint)" strokeWidth={2} strokeDasharray="5 5" strokeLinecap="round" />
              <text x={x(n - 1) + 8} y={y(budget)} dy="0.32em" className="fill-fg-muted text-[11.5px]">
                Budget
              </text>
            </>
          ) : null}
          {shown && shown < n ? <line x1={x(shown - 1)} x2={x(shown - 1)} y1={PAD.top - 6} y2={y(0)} stroke="var(--color-sun-deep)" strokeOpacity={0.6} strokeWidth={2} /> : null}
          {shown ? (
            <>
              <path d={area} fill="url(#spend-fill)" />
              <path d={line} fill="none" stroke="var(--color-flight)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={x(shown - 1)} cy={y(end!.total)} r={4.5} fill="var(--color-flight)" stroke="var(--pane)" strokeWidth={2} />
              <text x={x(shown - 1) + 9} y={y(end!.total)} dy={budget && Math.abs(y(end!.total) - y(budget)) < 14 && shown === n ? "1.3em" : "0.32em"} className="fill-fg text-[11.5px] font-medium tabular">
                {money(end!.total, currency, { compact: true })}
              </text>
            </>
          ) : null}
          {h && hover !== null ? (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={y(0)} stroke="var(--fg-faint)" strokeWidth={1} />
              <circle cx={x(hover)} cy={y(h.total)} r={4.5} fill="var(--pane)" stroke="var(--color-flight)" strokeWidth={2} />
            </g>
          ) : null}
        </svg>
        {h && hover !== null ? (
          <div
            className="pointer-events-none absolute top-0 z-10 w-max min-w-40 rounded-[12px] bg-[var(--sheet)] px-3 py-2 text-[12.5px] shadow-[var(--veil-shadow)] backdrop-blur-xl"
            style={{ left: Math.min(Math.max(x(hover) - 80, 0), width - 170) }}
            role="status"
          >
            <p className="font-medium">{format(parseISO(h.day), "EEEE d MMMM")}</p>
            <p className="mt-1 flex justify-between gap-4 text-fg-muted">
              That day <span className="text-fg tabular">{money(h.spent, currency)}</span>
            </p>
            <p className="flex justify-between gap-4 text-fg-muted">
              So far <span className="text-fg tabular">{money(h.total, currency)}</span>
            </p>
            {budget ? (
              <p className="flex justify-between gap-4 text-fg-muted">
                Even pace <span className="text-fg tabular">{money(Math.round(pace(hover)), currency)}</span>
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      <table className="sr-only">
        <caption>{budget ? "Spending in budgeted categories by day" : "Spending by day"}</caption>
        <thead>
          <tr>
            <th>Day</th>
            <th>Spent</th>
            <th>So far</th>
          </tr>
        </thead>
        <tbody>
          {series.slice(0, shown).map((d) => (
            <tr key={d.day}>
              <td>{d.day}</td>
              <td>{money(d.spent, currency)}</td>
              <td>{money(d.total, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
