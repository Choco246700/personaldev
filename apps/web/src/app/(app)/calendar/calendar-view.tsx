"use client";

import {
  addDays,
  addMonths,
  addWeeks,
  differenceInMinutes,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  max as maxDate,
  min as minDate,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ChevronLeft, ChevronRight, MapPin, Plus, Repeat } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useUI } from "@/components/shell/ui-context";
import { Button, IconButton } from "@/components/ui/button";
import { Segmented } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { useMounted } from "@/lib/use-mounted";
import { useAreas, useEvents, usePreferences, useTasks } from "@/lib/queries";
import type { AreaDTO, OccurrenceDTO, TaskDTO } from "@/lib/types";

type View = "day" | "week" | "month" | "agenda";
const HOUR = 56;

export function CalendarView() {
  if (!useMounted()) return <div className="veil h-[80vh]" aria-busy />;
  return <CalendarLive />;
}

function CalendarLive() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { openEvent } = useUI();
  const { data: prefs } = usePreferences();
  const weekStartsOn = prefs?.weekStartsOn ?? 1;

  const view = (["day", "week", "month", "agenda"].includes(params.get("view") ?? "")
    ? params.get("view")
    : typeof window !== "undefined" && window.innerWidth < 640
      ? "day"
      : "week") as View;
  const cursor = params.get("date") ? parseISO(params.get("date")!) : new Date();

  const set = (patch: { view?: View; date?: Date }) => {
    const p = new URLSearchParams(params);
    if (patch.view) p.set("view", patch.view);
    if (patch.date) p.set("date", format(patch.date, "yyyy-MM-dd"));
    router.replace(`${pathname}?${p}` as "/calendar");
  };

  const [from, to] = useMemo(() => {
    if (view === "day") return [startOfDay(cursor), addDays(startOfDay(cursor), 1)];
    if (view === "week") {
      const s = startOfWeek(cursor, { weekStartsOn });
      return [s, addDays(s, 7)];
    }
    if (view === "month") {
      const s = startOfWeek(startOfMonth(cursor), { weekStartsOn });
      return [s, addDays(endOfWeek(endOfMonth(cursor), { weekStartsOn }), 1)];
    }
    return [startOfDay(new Date()), addDays(startOfDay(new Date()), 30)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, params.get("date"), weekStartsOn]);

  const { data: events = [], isFetching } = useEvents(from, to);
  const { data: tasks = [] } = useTasks("all");
  const { data: areas } = useAreas();
  const dated = tasks.filter((t) => t.dueAt && new Date(t.dueAt) >= from && new Date(t.dueAt) < to);

  const step = (dir: 1 | -1) => {
    const d = view === "day" ? addDays(cursor, dir) : view === "week" ? addWeeks(cursor, dir) : view === "month" ? addMonths(cursor, dir) : cursor;
    set({ date: d });
  };

  const title =
    view === "day"
      ? format(cursor, "EEEE d MMMM")
      : view === "week"
        ? isSameMonth(from, addDays(to, -1))
          ? format(from, "MMMM yyyy")
          : `${format(from, "MMM")} – ${format(addDays(to, -1), "MMM yyyy")}`
        : view === "month"
          ? format(cursor, "MMMM yyyy")
          : "Next 30 days";

  return (
    <div className="veil flex h-[calc(100dvh-110px)] min-h-[560px] flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-4 sm:px-6">
        <h1 className="mr-2 font-display text-[clamp(1.6rem,1.3rem+1vw,2.2rem)] leading-none tracking-[-0.02em]">{title}</h1>
        {view !== "agenda" ? (
          <div className="flex items-center gap-1">
            <IconButton label="Previous" size="sm" onClick={() => step(-1)}>
              <ChevronLeft className="size-4" />
            </IconButton>
            <Button size="sm" variant="secondary" onClick={() => set({ date: new Date() })}>Today</Button>
            <IconButton label="Next" size="sm" onClick={() => step(1)}>
              <ChevronRight className="size-4" />
            </IconButton>
          </div>
        ) : null}
        {isFetching ? <span className="size-1.5 animate-pulse rounded-full bg-accent" aria-label="Loading" /> : null}
        <div className="ml-auto flex items-center gap-2">
          <Segmented
            label="Calendar view"
            size="sm"
            value={view}
            onChange={(v) => set({ view: v })}
            options={[
              { value: "day", label: "Day" },
              { value: "week", label: "Week" },
              { value: "month", label: "Month" },
              { value: "agenda", label: "Agenda" },
            ]}
          />
          <Button size="sm" variant="primary" onClick={() => openEvent({})}>
            <Plus className="size-3.5" />
            <span className="max-sm:hidden">New event</span>
          </Button>
        </div>
      </header>

      {view === "day" || view === "week" ? (
        <TimeGrid days={Array.from({ length: view === "day" ? 1 : 7 }, (_, i) => addDays(from, i))} events={events} tasks={dated} areas={areas} dayStart={prefs?.dayStart ?? "07:00"} />
      ) : view === "month" ? (
        <MonthGrid from={from} to={to} cursor={cursor} events={events} tasks={dated} onDay={(d) => set({ view: "day", date: d })} />
      ) : (
        <Agenda events={events} tasks={dated} />
      )}
    </div>
  );
}

// ── Day / week ───────────────────────────────────────────────────────────
interface Placed {
  e: OccurrenceDTO;
  start: Date;
  end: Date;
  lane: number;
  lanes: number;
}

/** Overlapping events share the column side by side. */
function layout(events: OccurrenceDTO[], day: Date): Placed[] {
  const dayStart = startOfDay(day);
  const dayEnd = addDays(dayStart, 1);
  const items = events
    .filter((e) => !e.allDay && new Date(e.occurrenceStart) < dayEnd && new Date(e.occurrenceEnd) > dayStart)
    .map((e) => ({
      e,
      start: maxDate([new Date(e.occurrenceStart), dayStart]),
      end: minDate([new Date(e.occurrenceEnd), dayEnd]),
      lane: 0,
      lanes: 1,
    }))
    .sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime());

  const out: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = 0;
  const flush = () => {
    const laneEnds: number[] = [];
    for (const it of cluster) {
      let lane = laneEnds.findIndex((end) => end <= it.start.getTime());
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = it.end.getTime();
      it.lane = lane;
    }
    for (const it of cluster) it.lanes = laneEnds.length;
    out.push(...cluster);
    cluster = [];
  };
  for (const it of items) {
    if (cluster.length && it.start.getTime() >= clusterEnd) flush();
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.end.getTime());
  }
  flush();
  return out;
}

function TimeGrid({ days, events, tasks, areas, dayStart }: { days: Date[]; events: OccurrenceDTO[]; tasks: TaskDTO[]; areas?: AreaDTO[]; dayStart: string }) {
  const { openEvent, openTask } = useUI();
  const scroller = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const showsToday = days.some((d) => isSameDay(d, new Date()));
    const h = showsToday ? Math.max(0, new Date().getHours() - 1.5) : Number(dayStart.split(":")[0]);
    el.scrollTop = h * HOUR;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0]?.getTime()]);

  const colorOf = (e: OccurrenceDTO) => areas?.find((a) => a.id === e.areaId)?.color;
  const cols = days.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Day headers + all-day row */}
      <div className="grid border-b border-line" style={{ gridTemplateColumns: `56px repeat(${cols}, minmax(0,1fr))` }}>
        <div />
        {days.map((d) => {
          const today = isSameDay(d, now);
          const allDay = events.filter((e) => e.allDay && new Date(e.occurrenceStart) < addDays(startOfDay(d), 1) && new Date(e.occurrenceEnd) > startOfDay(d));
          const due = tasks.filter((t) => isSameDay(new Date(t.dueAt!), d) && !t.dueHasTime);
          return (
            <div key={d.toISOString()} className="min-w-0 border-l border-line px-1.5 pt-2 pb-2">
              <div className={cn("flex items-baseline gap-1.5 px-1", cols === 1 && "hidden")}>
                <span className="text-xs text-fg-muted">{format(d, "EEE")}</span>
                <span className={cn("grid size-7 place-items-center rounded-full text-[15px] font-semibold tabular", today && "bg-accent text-accent-fg")}>{format(d, "d")}</span>
              </div>
              <div className="mt-1 flex flex-col gap-0.5">
                {allDay.map((e) => (
                  <button key={e.occurrenceId} type="button" onClick={() => openEvent({ id: e.id })} className="truncate rounded-md bg-[color-mix(in_oklab,var(--color-flight)_16%,transparent)] px-1.5 py-0.5 text-left text-xs font-medium">
                    {e.title}
                  </button>
                ))}
                {due.map((t) => (
                  <button key={t.id} type="button" onClick={() => openTask(t.id)} className="flex items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-left text-xs text-fg-muted hover:bg-well">
                    <span className="size-2 shrink-0 rounded-full border-[1.5px] border-sun-deep" />
                    <span className="truncate">{t.title}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div ref={scroller} className="scrollbar-quiet relative min-h-0 flex-1 overflow-y-auto">
        <div className="relative grid" style={{ gridTemplateColumns: `56px repeat(${cols}, minmax(0,1fr))`, height: HOUR * 24 }}>
          {/* Hour labels */}
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="absolute right-2 -translate-y-1/2 text-[11px] text-fg-faint tabular" style={{ top: h * HOUR }}>
                {h === 0 ? "" : `${h}:00`}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const placed = layout(events, d);
            const today = isSameDay(d, now);
            const timedTasks = tasks.filter((t) => t.dueHasTime && isSameDay(new Date(t.dueAt!), d));
            return (
              <div
                key={d.toISOString()}
                className="relative border-l border-line"
                onClick={(ev) => {
                  if (ev.target !== ev.currentTarget) return;
                  const rect = ev.currentTarget.getBoundingClientRect();
                  const minutes = Math.floor(((ev.clientY - rect.top) / HOUR) * 2) * 30;
                  const s = new Date(startOfDay(d).getTime() + minutes * 60_000);
                  openEvent({ startsAt: s, endsAt: new Date(s.getTime() + 60 * 60_000) });
                }}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-line" style={{ top: h * HOUR }} />
                ))}
                {placed.map(({ e, start, end, lane, lanes }) => {
                  const top = (differenceInMinutes(start, startOfDay(d)) / 60) * HOUR;
                  const height = Math.max(22, (differenceInMinutes(end, start) / 60) * HOUR - 2);
                  const focus = e.kind === "focus";
                  const color = colorOf(e) ?? (focus ? "var(--color-aurora)" : "var(--color-flight)");
                  const past = end < now;
                  return (
                    <button
                      key={e.occurrenceId}
                      type="button"
                      onClick={() => openEvent({ id: e.id })}
                      className={cn(
                        "absolute overflow-hidden rounded-[10px] px-2 py-1 text-left transition-[filter] hover:brightness-[1.03]",
                        focus && "border border-dashed",
                        past && "opacity-60",
                      )}
                      style={{
                        top: top + 1,
                        height,
                        left: `calc(${(lane / lanes) * 100}% + 3px)`,
                        width: `calc(${100 / lanes}% - 6px)`,
                        background: `color-mix(in oklab, ${color} ${focus ? 14 : 20}%, var(--pane))`,
                        borderColor: focus ? `color-mix(in oklab, ${color} 50%, transparent)` : undefined,
                        boxShadow: focus ? undefined : `inset 3px 0 0 ${color}`,
                      }}
                    >
                      <span className="block truncate text-[12.5px] leading-tight font-semibold">{e.title}</span>
                      {height > 34 ? (
                        <span className="flex items-center gap-1 truncate text-[11px] text-fg-muted tabular">
                          {format(new Date(e.occurrenceStart), "H:mm")}–{format(new Date(e.occurrenceEnd), "H:mm")}
                          {e.recurring ? <Repeat className="size-3" /> : null}
                        </span>
                      ) : null}
                      {height > 56 && e.location ? (
                        <span className="flex items-center gap-1 truncate text-[11px] text-fg-faint">
                          <MapPin className="size-3" />
                          {e.location}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
                {timedTasks.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openTask(t.id)}
                    className="absolute right-1 left-1 flex items-center gap-1.5 text-left text-[11.5px] text-fg-muted hover:text-fg"
                    style={{ top: (differenceInMinutes(new Date(t.dueAt!), startOfDay(d)) / 60) * HOUR - 8 }}
                    title={`Due: ${t.title}`}
                  >
                    <span className="size-2.5 shrink-0 rounded-full border-[1.75px] border-sun-deep bg-[var(--pane)]" />
                    <span className="truncate">{t.title}</span>
                  </button>
                ))}
                {today ? (
                  <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: (differenceInMinutes(now, startOfDay(d)) / 60) * HOUR }}>
                    <span className="-ml-1.5 size-3 rounded-full bg-sun shadow-[0_0_12px_var(--color-sun)]" />
                    <span className="h-[2px] flex-1 bg-sun" />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── Month ────────────────────────────────────────────────────────────────
function MonthGrid({ from, to, cursor, events, tasks, onDay }: { from: Date; to: Date; cursor: Date; events: OccurrenceDTO[]; tasks: TaskDTO[]; onDay: (d: Date) => void }) {
  const { openEvent, openTask } = useUI();
  const days: Date[] = [];
  for (let d = from; d < to; d = addDays(d, 1)) days.push(d);
  const now = new Date();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid grid-cols-7 border-b border-line">
        {days.slice(0, 7).map((d) => (
          <div key={d.toISOString()} className="px-3 py-2 text-xs text-fg-muted">{format(d, "EEE")}</div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7" style={{ gridTemplateRows: `repeat(${days.length / 7}, minmax(0,1fr))` }}>
        {days.map((d) => {
          const items = [
            ...events
              .filter((e) => new Date(e.occurrenceStart) < addDays(startOfDay(d), 1) && new Date(e.occurrenceEnd) > startOfDay(d))
              .map((e) => ({ key: e.occurrenceId, title: e.title, time: e.allDay ? null : format(new Date(e.occurrenceStart), "H:mm"), kind: e.kind, open: () => openEvent({ id: e.id }) })),
            ...tasks
              .filter((t) => isSameDay(new Date(t.dueAt!), d))
              .map((t) => ({ key: t.id, title: t.title, time: null, kind: "task" as const, open: () => openTask(t.id) })),
          ];
          const inMonth = isSameMonth(d, cursor);
          return (
            <div key={d.toISOString()} className={cn("flex min-w-0 flex-col gap-0.5 border-r border-b border-line p-1.5", !inMonth && "bg-well/40")}>
              <button
                type="button"
                onClick={() => onDay(d)}
                className={cn(
                  "mb-0.5 grid size-7 place-items-center self-start rounded-full text-[13px] tabular hover:bg-well",
                  isSameDay(d, now) ? "bg-accent font-semibold text-accent-fg hover:bg-accent" : inMonth ? "text-fg" : "text-fg-faint",
                )}
                aria-label={format(d, "EEEE d MMMM")}
              >
                {format(d, "d")}
              </button>
              {items.slice(0, 3).map((it) => (
                <button key={it.key} type="button" onClick={it.open} className="flex min-w-0 items-center gap-1.5 rounded-md px-1 py-px text-left text-[12px] hover:bg-well">
                  <span className={cn("size-1.5 shrink-0 rounded-full", it.kind === "task" ? "border border-sun-deep" : it.kind === "focus" ? "bg-aurora" : "bg-flight")} />
                  {it.time ? <span className="text-fg-faint tabular max-md:hidden">{it.time}</span> : null}
                  <span className="truncate">{it.title}</span>
                </button>
              ))}
              {items.length > 3 ? (
                <button type="button" onClick={() => onDay(d)} className="px-1 text-left text-[11.5px] text-fg-muted hover:text-fg">
                  {items.length - 3} more
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Agenda ───────────────────────────────────────────────────────────────
function Agenda({ events, tasks }: { events: OccurrenceDTO[]; tasks: TaskDTO[] }) {
  const { openEvent, openTask } = useUI();
  const now = new Date();
  const rows = [
    ...events.filter((e) => new Date(e.occurrenceEnd) > now).map((e) => ({ key: e.occurrenceId, at: new Date(e.occurrenceStart), end: new Date(e.occurrenceEnd), title: e.title, sub: e.location, allDay: e.allDay, kind: e.kind as string, open: () => openEvent({ id: e.id }) })),
    ...tasks.map((t) => ({ key: t.id, at: new Date(t.dueAt!), end: null, title: t.title, sub: null, allDay: !t.dueHasTime, kind: "task", open: () => openTask(t.id) })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const byDay = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = format(maxDate([r.at, startOfDay(now)]), "yyyy-MM-dd");
    byDay.set(k, [...(byDay.get(k) ?? []), r]);
  }
  if (!rows.length) return <p className="p-10 text-center text-fg-muted">Nothing in the next 30 days. Enjoy the quiet, or add an event.</p>;
  return (
    <div className="scrollbar-quiet flex-1 overflow-y-auto px-3 py-4 sm:px-6">
      {[...byDay.entries()].map(([k, items]) => {
        const d = parseISO(k);
        return (
          <section key={k} className="grid grid-cols-[72px_1fr] gap-4 border-b border-line py-4 last:border-0 sm:grid-cols-[110px_1fr]">
            <div>
              <p className={cn("font-display text-3xl leading-none tabular", isSameDay(d, now) && "text-accent")}>{format(d, "d")}</p>
              <p className="mt-1 text-xs text-fg-muted">{isSameDay(d, now) ? "Today" : format(d, "EEE, MMM")}</p>
            </div>
            <ul className="flex flex-col">
              {items.map((r) => (
                <li key={r.key}>
                  <button type="button" onClick={r.open} className="flex w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left hover:bg-well">
                    <span className="w-24 shrink-0 text-[13px] text-fg-muted tabular">{r.allDay ? (r.kind === "task" ? "Due" : "All day") : `${format(r.at, "H:mm")}${r.end ? `–${format(r.end, "H:mm")}` : ""}`}</span>
                    <span className={cn("h-6 w-[3px] shrink-0 rounded-full", r.kind === "task" ? "bg-sun" : r.kind === "focus" ? "bg-aurora/60" : "bg-flight")} />
                    <span className="min-w-0">
                      <span className="block truncate">{r.title}</span>
                      {r.sub ? <span className="block truncate text-xs text-fg-faint">{r.sub}</span> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
