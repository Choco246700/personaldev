"use client";

import { addDay, describeSchedule, isDueOn, type HabitSchedule } from "@lifepilot/core/habits";
import { format, parseISO } from "date-fns";
import { Archive, ArchiveRestore, BellRing, Check, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Segmented, Switch } from "@/components/ui/misc";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAreas, useCheckIn, useDeleteHabit, useGoals, usePreferences, useSaveHabit } from "@/lib/queries";
import type { HabitDTO } from "@/lib/types";

/** Today's date on this device, as the server stores check-ins. */
export const todayString = () => format(new Date(), "yyyy-MM-dd");

/** How far back a missed tick can still be added (matches the server). */
const BACKFILL_DAYS = 7;

export function streakLabel(h: HabitDTO) {
  const { current, unit } = h.stats;
  if (!current) return null;
  return unit === "week" ? `${current}-week streak` : `${current}-day streak`;
}

/** One line under a habit's name: its rhythm, then how it's going. */
export function habitLine(h: HabitDTO, weekStartsOn: 0 | 1, today: string) {
  const parts = [describeSchedule(h.schedule, weekStartsOn)];
  if (h.schedule.kind === "weekly") {
    const ws = addDay(today, -((parseISO(today).getDay() - weekStartsOn + 7) % 7));
    const done = h.recent.filter((d) => d >= ws && d <= today).length;
    parts.push(`${Math.min(done, h.schedule.times)} of ${h.schedule.times} this week`);
  }
  const streak = streakLabel(h);
  if (streak) parts.push(streak);
  return parts.join(", ");
}

/** The big round tick for today. Dashed when today isn't a due day, so ticking it is a bonus. */
export function HabitCheck({ habit, today, size = 34 }: { habit: HabitDTO; today: string; size?: number }) {
  const checkIn = useCheckIn();
  const done = habit.recent.includes(today);
  const due = isDueOn(habit.schedule, today);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={done ? `${habit.title}: done today` : `Mark ${habit.title} done today`}
      onClick={(e) => {
        e.stopPropagation();
        checkIn.mutate({ id: habit.id, day: today, done: !done });
      }}
      className="group relative grid shrink-0 place-items-center rounded-full transition-transform active:scale-90"
      style={{ width: size, height: size }}
    >
      <span
        className={cn(
          "absolute inset-0 rounded-full border-2 transition-[background,border-color,box-shadow] duration-300",
          done
            ? "border-sun-deep bg-sun shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-sun)_28%,transparent)]"
            : due
              ? "border-line-strong group-hover:border-sun-deep"
              : "border-dashed border-line-strong group-hover:border-sun-deep",
        )}
      />
      <Check
        className={cn("relative size-[55%] text-ink transition-[opacity,transform] duration-200", done ? "scale-100 opacity-100" : "scale-50 opacity-0")}
        strokeWidth={3}
      />
    </button>
  );
}

/**
 * The last two weeks, oldest on the left. Filled: done. Ring: due but missed.
 * Small dot: not a due day. Days inside the backfill window can be tapped.
 */
export function HabitDots({ habit, today, days = 14 }: { habit: HabitDTO; today: string; days?: number }) {
  const checkIn = useCheckIn();
  const done = new Set(habit.recent);
  const list = Array.from({ length: days }, (_, i) => addDay(today, i - days + 1));
  return (
    <ol className="flex items-center gap-[5px]" aria-label={`${habit.title}, last ${days} days`}>
      {list.map((day) => {
        const isDone = done.has(day);
        const before = day < habit.startDay && !isDone;
        const due = isDueOn(habit.schedule, day) || habit.schedule.kind === "weekly";
        const editable = day <= today && day >= addDay(today, -BACKFILL_DAYS);
        const label = `${format(parseISO(day), "EEE d MMM")}: ${isDone ? "done" : before ? "before you started" : due ? (day === today ? "not yet" : "missed") : "not due"}`;
        const dot = (
          <span
            className={cn(
              "block rounded-full transition-[background,box-shadow,transform] duration-200",
              isDone
                ? "size-3 bg-sun-deep"
                : before
                  ? "size-1 bg-line"
                  : due
                    ? cn("size-3 shadow-[inset_0_0_0_1.5px_var(--line-strong)]", day === today && "shadow-[inset_0_0_0_1.5px_var(--accent)]")
                    : "size-1.5 bg-line-strong",
            )}
          />
        );
        return (
          <li key={day} className="grid size-3.5 place-items-center">
            {editable ? (
              <button
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={isDone}
                onClick={() => checkIn.mutate({ id: habit.id, day, done: !isDone })}
                className="grid size-3.5 place-items-center rounded-full outline-offset-2 hover:scale-125"
              >
                {dot}
              </button>
            ) : (
              <span title={label} aria-label={label} role="img" className="grid size-3.5 place-items-center">
                {dot}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function HabitRow({ habit, today, onEdit }: { habit: HabitDTO; today: string; onEdit: () => void }) {
  const { data: prefs } = usePreferences();
  const save = useSaveHabit();
  const del = useDeleteHabit();
  const archived = Boolean(habit.archivedAt);
  return (
    <li className="flex items-center gap-3 rounded-[14px] px-3 py-3 transition-colors hover:bg-well/60">
      {archived ? null : <HabitCheck habit={habit} today={today} />}
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 text-left">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[15px] font-medium">{habit.title}</span>
          {habit.reminderTime ? <BellRing className="size-3 shrink-0 text-fg-faint" aria-label={`Nudge at ${habit.reminderTime}`} /> : null}
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-fg-muted">{habitLine(habit, prefs?.weekStartsOn ?? 1, today)}</span>
      </button>
      {archived ? null : (
        <div className="hidden @lg:block">
          <HabitDots habit={habit} today={today} />
        </div>
      )}
      <Menu>
        <MenuTrigger asChild>
          <IconButton label={`More for ${habit.title}`} size="sm">
            <MoreHorizontal className="size-4" />
          </IconButton>
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={<Pencil />} onSelect={onEdit}>
            Edit
          </MenuItem>
          <MenuItem
            icon={archived ? <ArchiveRestore /> : <Archive />}
            onSelect={() =>
              save.mutate({ id: habit.id, body: { archived: !archived } }, { onSuccess: () => toast.success(archived ? "Habit restored" : "Habit archived") })
            }
          >
            {archived ? "Restore" : "Archive"}
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            danger
            icon={<Trash2 />}
            onSelect={() => {
              if (window.confirm(`Delete “${habit.title}” and all its check-ins? Archiving keeps the history.`)) del.mutate(habit.id);
            }}
          >
            Delete
          </MenuItem>
        </MenuContent>
      </Menu>
    </li>
  );
}

const WEEKDAYS = [
  { d: 0, short: "S", long: "Sunday" },
  { d: 1, short: "M", long: "Monday" },
  { d: 2, short: "T", long: "Tuesday" },
  { d: 3, short: "W", long: "Wednesday" },
  { d: 4, short: "T", long: "Thursday" },
  { d: 5, short: "F", long: "Friday" },
  { d: 6, short: "S", long: "Saturday" },
];

type Kind = HabitSchedule["kind"];

/** Create or edit a habit. `habit` absent means new; `goalId` pre-links a new one. */
export function HabitDialog({
  open,
  onOpenChange,
  habit,
  goalId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  habit?: HabitDTO | null;
  goalId?: string | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={habit ? "Edit habit" : "New habit"} description={habit ? undefined : "Something small you want to do regularly."}>
        {open ? <HabitForm habit={habit ?? null} goalId={goalId ?? null} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function HabitForm({ habit, goalId, onDone }: { habit: HabitDTO | null; goalId: string | null; onDone: () => void }) {
  const { data: prefs } = usePreferences();
  const { data: goals } = useGoals();
  const { data: areas } = useAreas();
  const save = useSaveHabit();
  const weekStartsOn = prefs?.weekStartsOn ?? 1;
  const s = habit?.schedule;
  const [title, setTitle] = useState(habit?.title ?? "");
  const [notes, setNotes] = useState(habit?.notes ?? "");
  const [kind, setKind] = useState<Kind>(s?.kind ?? "daily");
  const [days, setDays] = useState<number[]>(s?.kind === "days" ? s.days : [1, 3, 5]);
  const [times, setTimes] = useState(s?.kind === "weekly" ? s.times : 3);
  const [remind, setRemind] = useState(Boolean(habit?.reminderTime));
  const [time, setTime] = useState(habit?.reminderTime ?? "19:00");
  const [goal, setGoal] = useState(habit?.goalId ?? goalId ?? "");
  const [area, setArea] = useState(habit?.areaId ?? "");
  const [error, setError] = useState<string | null>(null);

  const ordered = [...WEEKDAYS.slice(weekStartsOn), ...WEEKDAYS.slice(0, weekStartsOn)];
  const schedule: HabitSchedule = kind === "daily" ? { kind } : kind === "days" ? { kind, days } : { kind, times };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (kind === "days" && !days.length) return setError("Pick at least one day.");
    save.mutate(
      {
        id: habit?.id,
        body: { title, notes: notes || null, schedule, reminderTime: remind ? time : null, goalId: goal || null, areaId: area || null },
      },
      {
        onSuccess: () => {
          toast.success(habit ? "Habit saved" : "Habit added");
          onDone();
        },
        onError: (err) => setError(err instanceof ApiError ? err.message : "Couldn't save the habit."),
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Habit">
        {(p) => <Input {...p} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Read 10 pages" autoFocus required maxLength={120} />}
      </Field>

      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-medium text-fg-muted">How often</span>
        <Segmented<Kind>
          label="How often"
          value={kind}
          onChange={setKind}
          options={[
            { value: "daily", label: "Every day" },
            { value: "days", label: "Some days" },
            { value: "weekly", label: "Times a week" },
          ]}
        />
        {kind === "days" ? (
          <div className="flex gap-1.5" role="group" aria-label="Days">
            {ordered.map((w) => {
              const on = days.includes(w.d);
              return (
                <button
                  key={w.d}
                  type="button"
                  aria-pressed={on}
                  aria-label={w.long}
                  onClick={() => setDays((d) => (on ? d.filter((x) => x !== w.d) : [...d, w.d]))}
                  className={cn(
                    "grid size-9 place-items-center rounded-full text-[13px] font-medium transition-colors",
                    on ? "bg-accent text-accent-fg" : "bg-well text-fg-muted hover:text-fg",
                  )}
                >
                  {w.short}
                </button>
              );
            })}
          </div>
        ) : null}
        {kind === "weekly" ? (
          <div className="flex items-center gap-2 text-[14px] text-fg-muted">
            <Select aria-label="Times a week" value={times} onChange={(e) => setTimes(Number(e.target.value))} className="!h-9 !w-20">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
            {times === 1 ? "time a week, any day" : "times a week, any days"}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[14px]">
            Nudge me
            <span className="block text-[13px] text-fg-faint">Only on days it isn't done yet.</span>
          </span>
          <Switch checked={remind} onCheckedChange={setRemind} label="Nudge me" />
        </div>
        {remind ? <Input type="time" aria-label="Nudge time" value={time} onChange={(e) => setTime(e.target.value)} className="!w-36" required /> : null}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Supports goal">
          {(p) => (
            <Select {...p} value={goal} onChange={(e) => setGoal(e.target.value)}>
              <option value="">None</option>
              {goals?.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </Select>
          )}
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

      <Field label="Notes">
        {(p) => <Textarea {...p} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Why it matters, or how you'll do it" className="!min-h-20" />}
      </Field>

      {error ? <p className="text-[13px] text-danger" role="alert">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {habit ? "Save habit" : "Add habit"}
        </Button>
      </div>
    </form>
  );
}
