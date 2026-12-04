"use client";

import { addDay, daysBetween } from "@lifepilot/core/habits";
import type { TaskInput } from "@lifepilot/core/schemas";
import { format, parseISO } from "date-fns";
import { ArrowLeft, CheckCircle2, CircleSlash, MoreHorizontal, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useUI } from "@/components/shell/ui-context";
import { Button, IconButton, Spinner } from "@/components/ui/button";
import { Dialog, DialogContent, Sheet } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Chip, Switch, TaskCheck } from "@/components/ui/misc";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAreas, useCreateTask, useDeleteGoal, useGoal, useGoalPart, usePreferences, useSaveGoal, useUpdateTask } from "@/lib/queries";
import type { GoalDetailDTO, GoalDTO, GoalPace } from "@/lib/types";
import { HabitCheck, HabitDialog, habitLine, todayString } from "./habits";

const PACE: Record<GoalPace, { label: string; tone: "ok" | "accent" | "warn" | "danger"; fill: string }> = {
  ahead: { label: "Ahead", tone: "ok", fill: "var(--color-ok)" },
  on_track: { label: "On track", tone: "accent", fill: "var(--color-flight)" },
  behind: { label: "Behind", tone: "warn", fill: "var(--color-warn)" },
  overdue: { label: "Past its date", tone: "danger", fill: "var(--color-danger)" },
};

export const pct = (p: number | null) => (p === null ? null : `${Math.round(p * 100)}%`);
const num = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

function daysLeftLabel(target: string, today: string) {
  const d = daysBetween(today, target);
  if (d === 0) return "due today";
  if (d < 0) return `${-d} ${d === -1 ? "day" : "days"} past`;
  if (d < 60) return `${d} ${d === 1 ? "day" : "days"} left`;
  const m = Math.round(d / 30.4);
  return `about ${m} months left`;
}

// ── Timeline ────────────────────────────────────────────────────────────
/**
 * Every dated goal on one shared calendar: a track from the day it started to
 * its target, filled as far as it has come, and one line through them all for
 * today. Undated goals follow as plain bars.
 */
export function GoalTimeline({ goals, onOpen }: { goals: GoalDTO[]; onOpen: (id: string) => void }) {
  const today = todayString();
  const dated = goals.filter((g) => g.targetDate).sort((a, b) => a.targetDate!.localeCompare(b.targetDate!));
  const undated = goals.filter((g) => !g.targetDate);

  // The window: a little before the earliest start, a little past the last target.
  const from = addDay([today, ...dated.map((g) => g.startedOn)].sort()[0]!, -7);
  const to = addDay([addDay(today, 30), ...dated.map((g) => g.targetDate!)].sort().at(-1)!, 10);
  const span = Math.max(1, daysBetween(from, to));
  const frac = (day: string) => Math.min(span, Math.max(0, daysBetween(from, day))) / span;
  const x = (day: string) => `${frac(day) * 100}%`;

  // Month (or quarter) marks along the top.
  const ticks: { day: string; label: string }[] = [];
  const step = span > 900 ? 6 : span > 400 ? 3 : 1;
  const start = parseISO(from);
  for (let d = new Date(start.getFullYear(), start.getMonth() + 1, 1); d <= parseISO(to); d.setMonth(d.getMonth() + step)) {
    const day = format(d, "yyyy-MM-dd");
    // Short labels so they fit on a phone; January carries the year. Ends are skipped so nothing spills over the edge.
    if (frac(day) > 0.04 && frac(day) < 0.96) ticks.push({ day, label: d.getMonth() === 0 ? format(d, "yyyy") : format(d, "MMM") });
  }

  return (
    <div>
      {dated.length ? (
        <div role="list" aria-label="Goals with a target date">
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,210px)_1fr]" aria-hidden>
            <span className="hidden sm:block" />
            <div className="relative h-12">
              {ticks.map((t) => (
                <span key={t.day} className="absolute top-0 -translate-x-1/2 text-[11px] whitespace-nowrap text-fg-faint tabular" style={{ left: x(t.day) }}>
                  {t.label}
                </span>
              ))}
              <NowMark left={x(today)} label={frac(today) > 0.85 ? "left" : "right"} top />
            </div>
          </div>
          {dated.map((g) => (
            <TimelineRow key={g.id} goal={g} x={x} today={today} onOpen={() => onOpen(g.id)} />
          ))}
        </div>
      ) : null}

      {undated.length ? (
        <div className={cn(dated.length && "mt-5 border-t border-line pt-4")}>
          {dated.length ? <h3 className="px-3 pb-1 text-[13px] font-medium text-fg-faint">No date set</h3> : null}
          <ul>
            {undated.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => onOpen(g.id)} className="flex w-full items-center gap-4 rounded-[12px] px-3 py-2.5 text-left hover:bg-well/60">
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{g.title}</span>
                  <span className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-well sm:w-40">
                    <span className="block h-full rounded-full bg-flight" style={{ width: `${(g.progress ?? 0) * 100}%` }} />
                  </span>
                  <span className="w-10 shrink-0 text-right text-[13px] text-fg-muted tabular">{pct(g.progress) ?? ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** The line for today. In the header it starts under the month labels and carries a tag. */
function NowMark({ left, label, top }: { left: string; label?: "left" | "right"; top?: boolean }) {
  return (
    <span className={cn("pointer-events-none absolute bottom-0 w-0", top ? "top-[22px]" : "top-0")} style={{ left }}>
      <span className="absolute inset-y-0 -left-px w-[2px] bg-sun-deep/70" />
      {label ? (
        <span className={cn("absolute top-0 rounded-full bg-sun px-1.5 text-[11px] leading-[18px] font-medium text-ink", label === "right" ? "left-1.5" : "right-1.5")}>Today</span>
      ) : null}
    </span>
  );
}

function TimelineRow({ goal: g, x, today, onOpen }: { goal: GoalDTO; x: (d: string) => string; today: string; onOpen: () => void }) {
  const pace = g.pace ? PACE[g.pace] : null;
  const fill = pace?.fill ?? "var(--color-flight)";
  const left = x(g.startedOn);
  const right = x(g.targetDate!);
  const p = g.progress ?? 0;
  const done = g.status === "done";
  return (
    <div role="listitem" className="group grid grid-cols-1 sm:grid-cols-[minmax(0,210px)_1fr]">
      <button type="button" onClick={onOpen} className="min-w-0 rounded-l-[12px] px-3 pt-3 text-left sm:py-3 sm:group-hover:bg-well/60">
        <span className="block truncate text-[15px] font-medium">{g.title}</span>
        <span className="block truncate text-[12.5px] text-fg-muted">
          {done ? "Done" : pace ? pace.label : "Not started"}
          {g.progress !== null ? `, ${pct(g.progress)}` : ""}
          {done ? "" : `, ${daysLeftLabel(g.targetDate!, today)}`}
        </span>
      </button>
      <button
        type="button"
        onClick={onOpen}
        tabIndex={-1}
        aria-hidden
        className="relative h-11 rounded-r-[12px] sm:h-auto sm:group-hover:bg-well/60"
      >
        <NowMark left={x(today)} />
        {/* The way from start to target. */}
        <span className="absolute top-1/2 h-[6px] -translate-y-1/2 rounded-full bg-well shadow-[inset_0_0_0_1px_var(--line)]" style={{ left, right: `calc(100% - ${right})` }}>
          <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500" style={{ width: `${p * 100}%`, background: fill }} />
          {/* Where it stands. */}
          {g.progress !== null ? (
            <span
              className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-pane"
              style={{ left: `${p * 100}%`, borderColor: fill }}
            />
          ) : null}
        </span>
        {/* The target. */}
        <span
          className={cn("absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[3px] border-2", done ? "border-ok bg-ok" : "border-fg-muted bg-pane")}
          style={{ left: right }}
          title={format(parseISO(g.targetDate!), "d MMM yyyy")}
        />
      </button>
    </div>
  );
}

// ── New / edit ──────────────────────────────────────────────────────────
export function GoalDialog({ open, onOpenChange, goal, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; goal?: GoalDTO | null; onCreated?: (id: string) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={goal ? "Edit goal" : "New goal"} description={goal ? undefined : "Where you want to be, and by when."}>
        {open ? <GoalForm goal={goal ?? null} onDone={(id) => { onOpenChange(false); if (!goal && id) onCreated?.(id); }} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function GoalForm({ goal, onDone }: { goal: GoalDTO | null; onDone: (id?: string) => void }) {
  const { data: areas } = useAreas();
  const save = useSaveGoal();
  const [title, setTitle] = useState(goal?.title ?? "");
  const [why, setWhy] = useState(goal?.why ?? "");
  const [target, setTarget] = useState(goal?.targetDate ?? "");
  const [area, setArea] = useState(goal?.areaId ?? "");
  const [measured, setMeasured] = useState(Boolean(goal?.measure));
  const [unit, setUnit] = useState(goal?.measure?.unit ?? "");
  const [start, setStart] = useState(goal?.measure ? String(goal.measure.start) : "0");
  const [end, setEnd] = useState(goal?.measure ? String(goal.measure.target) : "");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const measure = measured ? { unit: unit.trim(), start: Number(start), target: Number(end) } : null;
    if (measure && (!measure.unit || !Number.isFinite(measure.start) || !Number.isFinite(measure.target) || end === "")) {
      return setError("Give the number a unit, a starting point and a target.");
    }
    save.mutate(
      { id: goal?.id, body: { title, why: why || null, targetDate: target || null, areaId: area || null, measure } },
      {
        onSuccess: (g) => {
          toast.success(goal ? "Goal saved" : "Goal added");
          onDone(g.id);
        },
        onError: (err) => setError(err instanceof ApiError ? err.message : "Couldn't save the goal."),
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Goal">
        {(p) => <Input {...p} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Save for a new laptop" autoFocus required maxLength={160} />}
      </Field>
      <Field label="Why it matters" hint="Optional. Worth reading on the days it's hard.">
        {(p) => <Textarea {...p} value={why} onChange={(e) => setWhy(e.target.value)} className="!min-h-20" />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Target date">
          {(p) => <Input {...p} type="date" value={target} onChange={(e) => setTarget(e.target.value)} />}
        </Field>
        <Field label="Area">
          {(p) => (
            <Select {...p} value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">None</option>
              {areas?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      <div className="flex items-center justify-between gap-3">
        <span className="text-[14px]">
          Track a number
          <span className="block text-[13px] text-fg-faint">Money saved, kilograms, pages, kilometres. Otherwise progress comes from milestones and tasks.</span>
        </span>
        <Switch checked={measured} onCheckedChange={setMeasured} label="Track a number" />
      </div>
      {measured ? (
        <div className="grid grid-cols-3 gap-3">
          <Field label="From">{(p) => <Input {...p} inputMode="decimal" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
          <Field label="To">{(p) => <Input {...p} inputMode="decimal" value={end} onChange={(e) => setEnd(e.target.value)} placeholder="5000" required />}</Field>
          <Field label="Unit">{(p) => <Input {...p} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="GH₵, kg, km" maxLength={24} required />}</Field>
        </div>
      ) : null}

      {error ? <p className="text-[13px] text-danger" role="alert">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => onDone()}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {goal ? "Save goal" : "Add goal"}
        </Button>
      </div>
    </form>
  );
}

// ── Detail sheet ────────────────────────────────────────────────────────
export function GoalSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data: goal, isLoading, error } = useGoal(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(o) => !o && onClose()} title={goal?.title ?? "Goal"}>
      {goal ? (
        <GoalDetail key={goal.id} goal={goal} onClose={onClose} />
      ) : isLoading ? (
        <div className="grid flex-1 place-items-center">
          <Spinner />
        </div>
      ) : error ? (
        <div className="p-6 text-sm text-fg-muted">This goal doesn't exist any more.</div>
      ) : null}
    </Sheet>
  );
}

function GoalDetail({ goal: g, onClose }: { goal: GoalDetailDTO; onClose: () => void }) {
  const today = todayString();
  const save = useSaveGoal();
  const del = useDeleteGoal();
  const part = useGoalPart(g.id);
  const [editing, setEditing] = useState(false);
  const [habitOpen, setHabitOpen] = useState(false);
  const { data: prefs } = usePreferences();
  const pace = g.pace ? PACE[g.pace] : null;
  const status = (s: "active" | "done" | "dropped", msg: string) => save.mutate({ id: g.id, body: { status: s } }, { onSuccess: () => toast.success(msg) });

  return (
    <>
      <div className="flex items-center gap-1 border-b border-line px-3 py-2.5">
        <IconButton label="Close" size="sm" onClick={onClose}>
          <ArrowLeft className="size-4 md:hidden" />
          <X className="hidden size-4 md:block" />
        </IconButton>
        <div className="ml-auto flex items-center gap-1">
          {g.status === "active" ? (
            <Button size="sm" variant="ghost" onClick={() => status("done", "Goal reached. Well done.")}>
              <CheckCircle2 className="size-3.5" />
              Mark reached
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => status("active", "Goal reopened")}>
              <RotateCcw className="size-3.5" />
              Reopen
            </Button>
          )}
          <Menu>
            <MenuTrigger asChild>
              <IconButton label="More" size="sm">
                <MoreHorizontal className="size-4" />
              </IconButton>
            </MenuTrigger>
            <MenuContent>
              <MenuItem icon={<Pencil />} onSelect={() => setEditing(true)}>
                Edit
              </MenuItem>
              {g.status === "active" ? (
                <MenuItem icon={<CircleSlash />} onSelect={() => status("dropped", "Goal dropped. It stays in your history.")}>
                  Drop this goal
                </MenuItem>
              ) : null}
              <MenuSeparator />
              <MenuItem
                danger
                icon={<Trash2 />}
                onSelect={() => {
                  if (window.confirm(`Delete “${g.title}”? Its milestones and numbers go too; linked tasks and habits stay.`)) del.mutate(g.id, { onSuccess: onClose });
                }}
              >
                Delete
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </div>

      <div className="scrollbar-quiet flex-1 overflow-y-auto px-5 pt-5 pb-10 sm:px-6">
        <h2 className="font-display text-[1.9rem] leading-tight tracking-[-0.02em] text-balance">{g.title}</h2>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {g.status === "done" ? <Chip tone="ok">Reached</Chip> : g.status === "dropped" ? <Chip>Dropped</Chip> : pace ? <Chip tone={pace.tone}>{pace.label}</Chip> : null}
          {g.targetDate ? (
            <span className="text-[13px] text-fg-muted">
              By {format(parseISO(g.targetDate), "d MMMM yyyy")}
              {g.status === "active" ? `, ${daysLeftLabel(g.targetDate, today)}` : ""}
            </span>
          ) : (
            <span className="text-[13px] text-fg-faint">No target date</span>
          )}
        </div>
        {g.why ? <p className="mt-4 font-display text-[17px] leading-relaxed text-pretty text-fg-muted italic">{g.why}</p> : null}

        <ProgressBlock goal={g} />

        {g.measure ? <MeasureBlock goal={g} part={part} /> : null}

        <Section title="Milestones" count={g.counts.milestones ? `${g.counts.milestonesDone} of ${g.counts.milestones}` : undefined}>
          <ul>
            {g.milestones.map((m) => (
              <li key={m.id} className="group flex items-center gap-3 rounded-[10px] px-2 py-1.5 hover:bg-well/60">
                <TaskCheck checked={Boolean(m.doneAt)} label={m.title} size={20} onChange={(v) => part.mutate({ path: `milestones/${m.id}`, method: "PATCH", body: { done: v } })} />
                <span className={cn("min-w-0 flex-1 text-[14.5px]", m.doneAt && "text-fg-faint line-through")}>{m.title}</span>
                {m.dueDate ? <span className="text-xs text-fg-faint tabular">{format(parseISO(m.dueDate), "d MMM")}</span> : null}
                <IconButton label={`Remove ${m.title}`} size="sm" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => part.mutate({ path: `milestones/${m.id}`, method: "DELETE" })}>
                  <X className="size-3.5" />
                </IconButton>
              </li>
            ))}
          </ul>
          <AddLine placeholder="Add a milestone" onAdd={(title) => part.mutateAsync({ path: "milestones", method: "POST", body: { title } })} />
        </Section>

        <LinkedTasks goal={g} />

        <Section title="Supporting habits">
          {g.habits.length ? (
            <ul>
              {g.habits.map((h) => (
                <li key={h.id} className="flex items-center gap-3 px-2 py-1.5">
                  <HabitCheck habit={h} today={today} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px]">{h.title}</span>
                    <span className="block truncate text-xs text-fg-faint">{habitLine(h, prefs?.weekStartsOn ?? 1, today)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 text-[13px] text-fg-faint">Habits that build toward this goal show here.</p>
          )}
          <button type="button" onClick={() => setHabitOpen(true)} className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2 text-[13px] text-fg-muted hover:bg-well hover:text-fg">
            <Plus className="size-3.5" />
            Add a habit
          </button>
        </Section>
      </div>

      <GoalDialog open={editing} onOpenChange={setEditing} goal={g} />
      <HabitDialog open={habitOpen} onOpenChange={setHabitOpen} goalId={g.id} />
    </>
  );
}

function ProgressBlock({ goal: g }: { goal: GoalDetailDTO }) {
  const fill = g.pace ? PACE[g.pace].fill : g.status === "done" ? "var(--color-ok)" : "var(--color-flight)";
  const source = g.measure
    ? null
    : [g.counts.milestones ? `${g.counts.milestonesDone} of ${g.counts.milestones} milestones` : null, g.counts.tasks ? `${g.counts.tasksDone} of ${g.counts.tasks} tasks` : null]
        .filter(Boolean)
        .join(" and ");
  return (
    <div className="mt-6 rounded-[16px] bg-well/70 px-4 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-display text-[2.6rem] leading-none tracking-[-0.03em] tabular">{pct(g.progress) ?? "0%"}</span>
        <span className="text-right text-[13px] text-fg-muted">
          {g.measure
            ? `${num(g.measureCurrent ?? g.measure.start)} of ${num(g.measure.target)} ${g.measure.unit}`
            : source || "Add milestones or link tasks to see progress"}
        </span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-pane">
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${(g.progress ?? 0) * 100}%`, background: fill }} />
      </div>
    </div>
  );
}

function MeasureBlock({ goal: g, part }: { goal: GoalDetailDTO; part: ReturnType<typeof useGoalPart> }) {
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const m = g.measure!;
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = Number(value.replace(",", "."));
    if (!Number.isFinite(v) || value.trim() === "") return toast.error("Enter a number.");
    part.mutate({ path: "entries", method: "POST", body: { value: v, note: note || null } }, { onSuccess: () => { setValue(""); setNote(""); } });
  }
  return (
    <Section title={`Where you are (${m.unit})`}>
      <form onSubmit={submit} className="flex gap-2 px-2">
        <Input aria-label={`Current value in ${m.unit}`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={num(g.measureCurrent ?? m.start)} className="!h-10 !w-28" />
        <Input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" maxLength={280} className="!h-10 flex-1" />
        <Button type="submit" variant="primary" loading={part.isPending}>
          Log
        </Button>
      </form>
      {g.entries.length ? (
        <ul className="mt-2">
          {g.entries.slice(0, 8).map((e) => (
            <li key={e.id} className="group flex items-center gap-3 rounded-[10px] px-2 py-1.5 text-[14px] hover:bg-well/60">
              <span className="w-20 text-xs text-fg-faint tabular">{format(new Date(e.at), "d MMM")}</span>
              <span className="font-medium tabular">
                {num(e.value)} {m.unit}
              </span>
              <span className="min-w-0 flex-1 truncate text-fg-muted">{e.note}</span>
              <IconButton label="Remove this entry" size="sm" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => part.mutate({ path: `entries/${e.id}`, method: "DELETE" })}>
                <X className="size-3.5" />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 px-2 text-[13px] text-fg-faint">
          Started at {num(m.start)} {m.unit}. Log where you are whenever it changes.
        </p>
      )}
    </Section>
  );
}

function LinkedTasks({ goal: g }: { goal: GoalDetailDTO }) {
  const { openTask } = useUI();
  const update = useUpdateTask();
  const create = useCreateTask();
  return (
    <Section title="Tasks" count={g.counts.tasks ? `${g.counts.tasksDone} of ${g.counts.tasks}` : undefined}>
      {g.tasks.length ? (
        <ul>
          {g.tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-[10px] px-2 py-1.5 hover:bg-well/60">
              <TaskCheck
                checked={t.status === "completed"}
                label={t.title}
                size={20}
                onChange={(v) => update.mutate({ id: t.id, patch: { status: v ? "completed" : "next" } })}
              />
              <button type="button" onClick={() => openTask(t.id)} className={cn("min-w-0 flex-1 truncate text-left text-[14.5px]", t.status === "completed" && "text-fg-faint line-through")}>
                {t.title}
              </button>
              {t.dueAt && t.status !== "completed" ? <span className="text-xs text-fg-faint tabular">{format(new Date(t.dueAt), "d MMM")}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-2 text-[13px] text-fg-faint">Link tasks from here, or pick this goal in any task.</p>
      )}
      <AddLine placeholder="Add a task for this goal" onAdd={(title) => create.mutateAsync({ title, goalId: g.id } as TaskInput)} />
    </Section>
  );
}

function Section({ title, count, children }: { title: string; count?: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h3 className="mb-1.5 flex items-baseline justify-between px-2 text-[14px] font-semibold">
        {title}
        {count ? <span className="text-xs font-normal text-fg-faint tabular">{count}</span> : null}
      </h3>
      {children}
    </section>
  );
}

function AddLine({ placeholder, onAdd }: { placeholder: string; onAdd: (title: string) => Promise<unknown> }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-1 flex items-center gap-2 px-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const t = value.trim();
        if (!t) return;
        setBusy(true);
        try {
          await onAdd(t);
          setValue("");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Plus className="size-4 shrink-0 text-fg-faint" />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        disabled={busy}
        className="h-9 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-fg-faint"
      />
    </form>
  );
}
