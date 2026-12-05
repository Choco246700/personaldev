"use client";

import { GettingStarted } from "@/components/onboarding/getting-started";
import { scoreTask } from "@lifepilot/core/planner";
import { addDays, format, isSameDay, startOfDay } from "date-fns";
import { ArrowUpRight, Bell, CalendarDays, FileClock, Inbox, Play, Plus, Receipt, Repeat2, Sparkles, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { HabitCheck, streakLabel, todayString } from "@/components/goals/habits";
import { PlanDialog } from "@/components/planner/plan-dialog";
import { useUI } from "@/components/shell/ui-context";
import { Clock } from "@/components/clock";
import { FlightPath, type Waypoint } from "@/components/sky/flight-path";
import { useSky } from "@/components/sky/sky-provider";
import { TaskRow } from "@/components/tasks/task-row";
import { Button } from "@/components/ui/button";
import { TaskCheck } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { dueLabel, greeting, timeLabel } from "@/lib/dates";
import { useMounted } from "@/lib/use-mounted";
import { useAreas, useBills, useEvents, useExpiringDocuments, useHabits, usePreferences, useReminders, useSaveHabit, useTasks, useUpdateTask } from "@/lib/queries";
import type { HabitDTO, OccurrenceDTO, TaskDTO } from "@/lib/types";
import { daysBetween, isDueOn } from "@lifepilot/core/habits";
import { dueLabel as billDue } from "@/components/money/bills-budgets";

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function at(day: Date, hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(day);
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d;
}

export function TodayView({ firstName }: { firstName: string }) {
  // Everything here depends on the visitor's clock, which the server can't know.
  if (!useMounted()) return <TodaySkeleton />;
  return <TodayLive firstName={firstName} />;
}

function TodaySkeleton() {
  return (
    <div className="mx-auto flex max-w-295 flex-col gap-3" aria-busy>
      <div className="veil h-110" />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="veil h-72 lg:col-span-7" />
        <div className="veil h-72 lg:col-span-5" />
      </div>
    </div>
  );
}

function TodayLive({ firstName }: { firstName: string }) {
  const now = useNow();
  const { sky } = useSky();
  const { openTask, openEvent, openCapture } = useUI();
  const [planOpen, setPlanOpen] = useState(false);
  const today = startOfDay(now);
  const weekEnd = addDays(today, 8);

  const { data: prefs } = usePreferences();
  const { data: areas } = useAreas();
  const { data: dueToday, isLoading: loadingTasks } = useTasks("today");
  const { data: upcoming } = useTasks("upcoming");
  const { data: inbox } = useTasks("inbox");
  const { data: events } = useEvents(today, weekEnd);
  const { data: reminders } = useReminders();
  const { data: habits } = useHabits();
  const update = useUpdateTask();

  const todaysEvents = useMemo(
    () => (events ?? []).filter((e) => new Date(e.occurrenceStart) < addDays(today, 1) && new Date(e.occurrenceEnd) > today),
    [events, today],
  );

  // The visible window: preferred day, stretched to include anything outside it.
  const [dayStart, dayEnd] = useMemo(() => {
    let s = at(today, prefs?.dayStart ?? "07:00");
    let e = at(today, prefs?.dayEnd ?? "22:00");
    for (const ev of todaysEvents) {
      if (ev.allDay) continue;
      const a = new Date(ev.occurrenceStart);
      const b = new Date(ev.occurrenceEnd);
      if (a < s && isSameDay(a, today)) s = new Date(a.setMinutes(0, 0, 0));
      if (b > e && isSameDay(b, today)) e = b;
    }
    if (now < s) s = new Date(new Date(now).setMinutes(0, 0, 0));
    if (now > e) e = new Date(Math.min(now.getTime() + 3600_000, addDays(today, 1).getTime() - 60_000));
    return [s, e];
  }, [today, prefs?.dayStart, prefs?.dayEnd, todaysEvents, now]);

  const waypoints = useMemo<Waypoint[]>(() => {
    const w: Waypoint[] = todaysEvents
      .filter((e) => !e.allDay)
      .map((e) => ({
        id: e.occurrenceId,
        title: e.title,
        start: new Date(e.occurrenceStart),
        end: new Date(e.occurrenceEnd),
        kind: e.kind === "focus" ? "focus" : "event",
      }));
    for (const t of dueToday ?? []) {
      if (t.dueAt && t.dueHasTime && isSameDay(new Date(t.dueAt), today)) {
        w.push({ id: `task-${t.id}`, title: t.title, start: new Date(t.dueAt), kind: "task" });
      }
    }
    for (const r of reminders?.active ?? []) {
      const d = new Date(r.remindAt);
      // A habit's nudge won't fire once the habit is done today.
      if (r.habitId && habits?.find((h) => h.id === r.habitId)?.recent.includes(format(today, "yyyy-MM-dd"))) continue;
      if (r.status === "pending" && isSameDay(d, today) && !r.eventId) w.push({ id: `rem-${r.id}`, title: r.title, start: d, kind: "reminder" });
    }
    return w;
  }, [todaysEvents, dueToday, reminders, habits, today]);

  const open = (dueToday ?? []).filter((t) => t.status !== "completed");
  const focus = useMemo(
    () => [...open].sort((a, b) => scoreOf(b, now) - scoreOf(a, now))[0] ?? null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dueToday, now],
  );
  const rest = open.filter((t) => t.id !== focus?.id);
  const overdue = open.filter((t) => t.dueAt && new Date(t.dueAt) < today);
  const remainingEvents = todaysEvents.filter((e) => !e.allDay && new Date(e.occurrenceEnd) > now && e.kind === "event");
  const allDay = todaysEvents.filter((e) => e.allDay);

  const comingUp = useMemo(() => buildComingUp(events ?? [], upcoming ?? [], now), [events, upcoming, now]);
  const firedReminders = reminders?.active.filter((r) => r.status === "fired") ?? [];
  const slipping = open.filter((t) => t.postponeCount >= 2);
  const { data: expiringAll } = useExpiringDocuments();
  const expiring = (expiringAll ?? []).filter((d) => d.daysLeft <= 60);
  const { data: allBills } = useBills();
  const todayStr = format(today, "yyyy-MM-dd");
  const billsDue = (allBills ?? []).filter((b) => daysBetween(todayStr, b.dueOn) <= 3);
  const billOverdue = billsDue.some((b) => b.dueOn < todayStr);

  const summary = (() => {
    if (loadingTasks) return " ";
    const parts: string[] = [];
    if (open.length) parts.push(`${open.length} ${open.length === 1 ? "task" : "tasks"} for today`);
    if (remainingEvents.length) parts.push(`${remainingEvents.length} ${remainingEvents.length === 1 ? "event" : "events"} still ahead`);
    if (!parts.length) return now.getHours() >= 18 ? "Nothing left on today's list. The evening is yours." : "Nothing due today. A good day to get ahead, or to rest.";
    return `You have ${parts.join(" and ")}.`;
  })();

  return (
    <div className="mx-auto flex max-w-295 flex-col gap-3">
      {/* Hero: greeting + flight path */}
      <section className="veil relative overflow-hidden px-5 pt-6 pb-3 sm:px-8 sm:pt-8" aria-labelledby="today-greeting">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="max-w-160">
            <p className="text-[14px] text-fg-muted">
              {format(now, "EEEE d MMMM")}
              <span className="text-fg-faint">, {sky.phaseLabel.toLowerCase()}</span>
              <span className="text-fg-faint"> · </span>
              <Clock secondsClassName="text-fg-faint opacity-100" />
            </p>
            <h1 id="today-greeting" className="mt-1.5 font-display text-display-lg text-balance">
              {greeting(now)}, {firstName}.
            </h1>
            <p className="mt-3 text-[16px] text-pretty text-fg-muted">{summary}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => openEvent({})}>
              <CalendarDays className="size-4" />
              Event
            </Button>
            <Button variant="primary" onClick={() => setPlanOpen(true)}>
              <Sparkles className="size-4" />
              Plan my day
            </Button>
          </div>
        </div>

        {allDay.length ? (
          <div className="mt-5 flex flex-wrap gap-1.5">
            {allDay.map((e) => (
              <button key={e.occurrenceId} type="button" onClick={() => openEvent({ id: e.id })} className="h-7 rounded-full bg-well px-3 text-[13px] text-fg-muted hover:text-fg">
                All day: {e.title}
              </button>
            ))}
          </div>
        ) : null}

        <div className="mt-4 -mx-2 sm:-mx-4">
          <FlightPath
            dayStart={dayStart}
            dayEnd={dayEnd}
            now={now}
            waypoints={waypoints}
            onSelect={(w) => {
              if (w.id.startsWith("task-")) openTask(w.id.slice(5));
              else if (w.id.startsWith("rem-")) window.location.assign("/reminders");
              else openEvent({ id: w.id.split(":")[0] });
            }}
          />
        </div>
      </section>

      <GettingStarted />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* What matters most + today's list */}
        <section className="veil flex flex-col p-3 sm:p-4 lg:col-span-7" aria-labelledby="today-list">
          {focus ? (
            <FocusCard task={focus} areaColor={areas?.find((a) => a.id === focus.areaId)?.color} now={now} onOpen={() => openTask(focus.id)} onStart={() => update.mutate({ id: focus.id, patch: { status: "in_progress" } })} onDone={() => update.mutate({ id: focus.id, patch: { status: "completed" } })} />
          ) : null}

          <div className="mt-2 flex items-center justify-between px-3 pt-3 pb-1">
            <h2 id="today-list" className="text-[15px] font-semibold">
              {focus ? "Also today" : "Today"}
            </h2>
            <button type="button" onClick={() => openCapture()} className="inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg">
              <Plus className="size-3.5" />
              Add
            </button>
          </div>

          {loadingTasks ? (
            <ul aria-busy className="flex flex-col gap-2 px-3 py-2">
              {[0, 1, 2].map((i) => <li key={i} className="h-10 animate-pulse rounded-[12px] bg-well" />)}
            </ul>
          ) : rest.length ? (
            <ul className="flex flex-col">
              {rest.map((t) => <TaskRow key={t.id} task={t} areas={areas} hideDue={!overdue.includes(t)} />)}
            </ul>
          ) : !focus ? (
            <div className="flex flex-col items-start gap-3 px-3 py-6">
              <p className="font-display text-[22px] leading-snug text-balance">Your list for today is clear.</p>
              <p className="max-w-md text-sm text-fg-muted">Capture what's on your mind and give it a day, or pull something forward from your upcoming tasks.</p>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" onClick={() => openCapture()}>
                  <Plus className="size-3.5" />
                  Capture a task
                </Button>
                <Link href="/tasks?view=upcoming" className="inline-flex h-8 items-center rounded-[10px] px-3 text-[13px] font-medium text-fg-muted hover:bg-well hover:text-fg">
                  See upcoming
                </Link>
              </div>
            </div>
          ) : (
            <p className="px-3 py-3 text-sm text-fg-faint">That’s the only thing due today.</p>
          )}
        </section>

        <div className="flex flex-col gap-3 lg:col-span-5">
          <DailyChecklist />

          {/* Coming up */}
          <section className="veil p-3 sm:p-4" aria-labelledby="coming-up">
            <div className="flex items-center justify-between px-3 pt-1 pb-2">
              <h2 id="coming-up" className="text-[15px] font-semibold">Coming up</h2>
              <Link href="/calendar" className="inline-flex items-center gap-0.5 text-[13px] text-fg-muted hover:text-fg">
                Calendar
                <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
            {comingUp.length ? (
              <ol className="relative flex flex-col">
                {comingUp.map((c, i) => (
                  <li key={c.key}>
                    {c.dayHeading && (i === 0 || comingUp[i - 1]!.dayHeading !== c.dayHeading) ? (
                      <p className="px-3 pt-3 pb-1 text-xs font-medium text-fg-faint first:pt-1">{c.dayHeading}</p>
                    ) : null}
                    <button
                      type="button"
                      onClick={c.onOpen === "task" ? () => openTask(c.id) : () => openEvent({ id: c.id })}
                      className="flex w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left transition-colors hover:bg-well"
                    >
                      <span className="w-14 shrink-0 text-[13px] text-fg-muted tabular">{c.time}</span>
                      <span className={cn("h-7 w-0.75 shrink-0 rounded-full", c.kind === "deadline" ? "bg-sun" : c.kind === "focus" ? "bg-aurora/60" : "bg-flight")} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14.5px]">{c.title}</span>
                        {c.sub ? <span className="block truncate text-xs text-fg-faint">{c.sub}</span> : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="px-3 pb-3 text-sm text-fg-muted">Nothing on the calendar or due in the next week.</p>
            )}
          </section>

          {/* Might be forgetting */}
          <section className="veil p-3 sm:p-4" aria-labelledby="forgetting">
            <h2 id="forgetting" className="px-3 pt-1 pb-2 text-[15px] font-semibold">Worth a look</h2>
            <ul className="flex flex-col">
              <Nudge
                show={firedReminders.length > 0}
                icon={<Bell />}
                tone="sun"
                href="/reminders"
                text={firedReminders.length === 1 ? `“${firedReminders[0]!.title}” is waiting for you` : `${firedReminders.length} reminders are waiting for you`}
              />
              <Nudge
                show={overdue.length > 0}
                icon={<TriangleAlert />}
                tone="danger"
                href="/tasks?view=overdue"
                text={overdue.length === 1 ? `“${overdue[0]!.title}” is overdue` : `${overdue.length} tasks are overdue`}
              />
              <Nudge
                show={slipping.length > 0}
                icon={<Repeat2 />}
                tone="warn"
                onClick={() => openTask(slipping[0]!.id)}
                text={
                  slipping.length === 1
                    ? `You've pushed “${slipping[0]!.title}” back ${slipping[0]!.postponeCount} times. Break it down, or let it go?`
                    : `${slipping.length} tasks keep getting pushed back`
                }
              />
              <Nudge
                show={expiring.length > 0}
                icon={<FileClock />}
                tone={expiring.some((d) => d.daysLeft <= 14) ? "danger" : "warn"}
                href={expiring.length === 1 ? `/documents?id=${expiring[0]!.id}` : "/documents"}
                text={
                  expiring.length === 1
                    ? expiring[0]!.daysLeft < 0
                      ? `“${expiring[0]!.title}” expired ${-expiring[0]!.daysLeft} ${expiring[0]!.daysLeft === -1 ? "day" : "days"} ago`
                      : `“${expiring[0]!.title}” expires ${expiring[0]!.daysLeft === 0 ? "today" : expiring[0]!.daysLeft === 1 ? "tomorrow" : `in ${expiring[0]!.daysLeft} days`}`
                    : `${expiring.length} documents expire within two months`
                }
              />
              <Nudge
                show={billsDue.length > 0}
                icon={<Receipt />}
                tone={billOverdue ? "danger" : "warn"}
                href="/money"
                text={
                  billsDue.length === 1
                    ? `${billsDue[0]!.title}: ${billDue(billsDue[0]!.dueOn, todayStr).text.toLowerCase()}`
                    : billOverdue
                      ? `${billsDue.length} bills need paying, some overdue`
                      : `${billsDue.length} bills are due in the next few days`
                }
              />
              <Nudge
                show={(inbox?.length ?? 0) > 0}
                icon={<Inbox />}
                tone="neutral"
                href="/tasks?view=inbox"
                text={`${inbox?.length} ${inbox?.length === 1 ? "item" : "items"} in your inbox still need a day or a home`}
              />
              {!firedReminders.length && !overdue.length && !slipping.length && !inbox?.length && !expiring.length && !billsDue.length ? (
                <li className="px-3 pb-2 text-sm text-fg-muted">Nothing’s slipping. Inbox empty, nothing overdue.</li>
              ) : null}
            </ul>
          </section>
        </div>
      </div>

      <PlanDialog open={planOpen} onOpenChange={setPlanOpen} dayStart={dayStart} dayEnd={dayEnd} events={todaysEvents} />
    </div>
  );
}

function scoreOf(t: TaskDTO, now: Date) {
  const s = scoreTask(
    { id: t.id, title: t.title, priority: t.priority as 0 | 1 | 2 | 3, dueAt: t.dueAt ? new Date(t.dueAt) : null, estimateMinutes: t.estimateMinutes, postponeCount: t.postponeCount },
    now,
  ).score;
  return s + (t.status === "in_progress" ? 30 : 0);
}

function FocusCard({ task, areaColor, now, onOpen, onStart, onDone }: { task: TaskDTO; areaColor?: string; now: Date; onOpen: () => void; onStart: () => void; onDone: () => void }) {
  const reason = scoreTask(
    { id: task.id, title: task.title, priority: task.priority as 0 | 1 | 2 | 3, dueAt: task.dueAt ? new Date(task.dueAt) : null, estimateMinutes: task.estimateMinutes, postponeCount: task.postponeCount },
    now,
  ).reason;
  const started = task.status === "in_progress";
  return (
    <div className="relative overflow-hidden rounded-[22px] bg-pane p-5 sm:p-6" style={{ boxShadow: "inset 0 0 0 1px var(--line)" }}>
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full opacity-50 blur-3xl"
        style={{ background: `radial-gradient(circle, color-mix(in oklab, ${areaColor ?? "var(--color-aurora)"} 55%, transparent), transparent 70%)` }}
      />
      <p className="relative text-[13px] font-medium text-fg-muted">{started ? "You're on it" : "Most important right now"}</p>
      <div className="relative mt-2 flex items-start gap-3.5">
        <div className="pt-1.5">
          <TaskCheck checked={false} onChange={onDone} color={areaColor} label={`Mark “${task.title}” done`} size={26} />
        </div>
        <button type="button" onClick={onOpen} className="text-left">
          <span className="font-display text-[clamp(1.6rem,1.2rem+1.2vw,2.15rem)] leading-[1.1] tracking-[-0.02em] text-balance">{task.title}</span>
        </button>
      </div>
      <p className="relative mt-3 ml-10.5 text-sm text-fg-muted">
        {task.dueAt && task.dueHasTime && new Date(task.dueAt) < now && isSameDay(new Date(task.dueAt), now)
          ? `Was due at ${timeLabel(new Date(task.dueAt))}${task.priority === 3 ? ", high priority" : ""}`
          : `${reason}${task.dueAt && task.dueHasTime ? `, by ${timeLabel(new Date(task.dueAt))}` : ""}`}
        {task.estimateMinutes ? `. Takes about ${task.estimateMinutes < 60 ? `${task.estimateMinutes} min` : `${Math.round((task.estimateMinutes / 60) * 10) / 10} h`}` : ""}
      </p>
      <div className="relative mt-5 ml-10.5 flex gap-2">
        {!started ? (
          <Button size="sm" variant="primary" onClick={onStart}>
            <Play className="size-3.5" fill="currentColor" />
            Start
          </Button>
        ) : null}
        <Button size="sm" variant="secondary" onClick={onDone}>Mark done</Button>
      </div>
    </div>
  );
}

function Nudge({ show, icon, text, href, onClick, tone }: { show: boolean; icon: React.ReactNode; text: string; href?: string; onClick?: () => void; tone: "sun" | "danger" | "warn" | "neutral" }) {
  if (!show) return null;
  const color = { sun: "text-sun-deep", danger: "text-danger", warn: "text-warn", neutral: "text-fg-faint" }[tone];
  const inner = (
    <>
      <span className={cn("mt-0.5 [&>svg]:size-4", color)}>{icon}</span>
      <span className="flex-1 text-[14px] text-pretty">{text}</span>
    </>
  );
  const cls = "flex w-full items-start gap-3 rounded-[12px] px-3 py-2.5 text-left transition-colors hover:bg-well";
  return <li>{href ? <Link href={href as "/tasks"} className={cls}>{inner}</Link> : <button type="button" onClick={onClick} className={cls}>{inner}</button>}</li>;
}

interface ComingItem {
  key: string;
  id: string;
  title: string;
  sub?: string;
  time: string;
  sortAt: number;
  dayHeading: string;
  kind: "event" | "focus" | "deadline";
  onOpen: "task" | "event";
}

function buildComingUp(events: OccurrenceDTO[], tasks: TaskDTO[], now: Date): ComingItem[] {
  const today = startOfDay(now);
  const heading = (d: Date) => (isSameDay(d, now) ? "Later today" : isSameDay(d, addDays(today, 1)) ? "Tomorrow" : format(d, "EEEE d MMM"));
  const items: ComingItem[] = [];
  for (const e of events) {
    const s = new Date(e.occurrenceStart);
    if (new Date(e.occurrenceEnd) <= now || e.allDay) continue;
    items.push({
      key: e.occurrenceId,
      id: e.id,
      title: e.title,
      sub: e.location ?? undefined,
      time: s < now ? "Now" : format(s, "H:mm"),
      sortAt: s.getTime(),
      dayHeading: heading(s),
      kind: e.kind === "focus" ? "focus" : "event",
      onOpen: "event",
    });
  }
  for (const t of tasks) {
    if (!t.dueAt) continue;
    const d = new Date(t.dueAt);
    if (d > addDays(today, 8)) continue;
    items.push({
      key: `t-${t.id}`,
      id: t.id,
      title: t.title,
      sub: "Due",
      time: t.dueHasTime ? format(d, "H:mm") : "Due",
      sortAt: t.dueHasTime ? d.getTime() : d.getTime() + 86_399_000,
      dayHeading: heading(d),
      kind: "deadline",
      onOpen: "task",
    });
  }
  return items
    .sort((a, b) => a.sortAt - b.sortAt)
    .slice(0, 9)
    .map((i) => (i.kind === "deadline" && i.time === "Due" ? { ...i, sub: undefined } : i));
}


/**
 * The daily checklist: things the person does every day (or on set days),
 * added right here and ticked off as they go. They come back unticked each
 * morning. Each item is a habit, so streaks and history come with it, and
 * the full set is managed under Goals.
 */
function DailyChecklist() {
  const { data: habits, isLoading } = useHabits();
  const save = useSaveHabit();
  const [draft, setDraft] = useState("");
  const today = todayString();
  const due = (habits ?? []).filter(
    (h: HabitDTO) =>
      h.recent.includes(today) ||
      (isDueOn(h.schedule, today) && (h.schedule.kind !== "weekly" || (h.stats.week?.done ?? 0) < h.schedule.times)),
  );
  const done = due.filter((h) => h.recent.includes(today)).length;

  function add(e: React.FormEvent) {
    e.preventDefault();
    const title = draft.trim();
    // Stays typeable while saving (so focus isn't lost between items), but one add at a time.
    if (!title || (save.isPending && !save.variables?.id)) return;
    save.mutate({ body: { title, schedule: { kind: "daily" } } }, { onSuccess: () => setDraft("") });
  }

  function remove(h: HabitDTO) {
    save.mutate(
      { id: h.id, body: { archived: true } },
      {
        onSuccess: () =>
          toast(`Took “${h.title}” off the checklist`, {
            description: "Its history is kept under Goals.",
            action: { label: "Undo", onClick: () => save.mutate({ id: h.id, body: { archived: false } }) },
          }),
      },
    );
  }

  return (
    <section className="veil p-3 sm:p-4" aria-labelledby="today-checklist">
      <div className="flex items-center justify-between px-3 pt-1 pb-2">
        <h2 id="today-checklist" className="text-[15px] font-semibold">
          Daily checklist
          {due.length ? (
            <span className="ml-2 text-[13px] font-normal text-fg-faint tabular">{done === due.length ? "all done" : `${done} of ${due.length}`}</span>
          ) : null}
        </h2>
        <Link href="/goals" className="inline-flex items-center gap-0.5 text-[13px] text-fg-muted hover:text-fg">
          All habits
          <ArrowUpRight className="size-3.5" />
        </Link>
      </div>
      {isLoading ? (
        <div className="mx-3 my-2 h-10 animate-pulse rounded-[12px] bg-well" />
      ) : due.length ? (
        <ul className="flex flex-col">
          {due.map((h) => {
            const isDone = h.recent.includes(today);
            const streak = streakLabel(h);
            return (
              <li key={h.id} className="group flex items-center gap-3 rounded-[12px] px-3 py-2 hover:bg-well">
                <HabitCheck habit={h} today={today} size={26} />
                <span className={cn("min-w-0 flex-1 truncate text-[14.5px] transition-colors", isDone && "text-fg-faint line-through decoration-fg-faint/60")}>{h.title}</span>
                {h.schedule.kind === "weekly" ? (
                  <span className="text-xs text-fg-faint tabular">
                    {Math.min(h.stats.week?.done ?? 0, h.schedule.times)}/{h.schedule.times} this week
                  </span>
                ) : streak ? (
                  <span className="text-xs text-fg-faint tabular">{streak}</span>
                ) : null}
                <button
                  type="button"
                  aria-label={`Take ${h.title} off the checklist`}
                  title="Take off the checklist"
                  onClick={() => remove(h)}
                  className="-mr-1 grid size-7 shrink-0 place-items-center rounded-lg text-fg-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-fg focus-visible:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-3 pb-2 text-[13.5px] text-pretty text-fg-muted">
          Things you do every day, like making your bed, praying or reading 20 pages. Tick them off as you go; they come back unticked each morning.
        </p>
      )}
      <form onSubmit={add} className="mt-1 flex items-center gap-3 rounded-[12px] px-3 py-1.5 focus-within:bg-well">
        <Plus className="size-4.5 shrink-0 text-fg-faint" aria-hidden />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          id="checklist-add"
          placeholder="Add to the checklist"
          aria-label="Add something to do every day"
          maxLength={120}
          className="h-8 min-w-0 flex-1 bg-transparent text-[14.5px] text-fg outline-none placeholder:text-fg-faint"
        />
        {draft.trim() ? (
          <Button type="submit" size="sm" variant="ghost" loading={save.isPending && !save.variables?.id}>
            Add
          </Button>
        ) : null}
      </form>
    </section>
  );
}
