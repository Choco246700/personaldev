"use client";

import { RECURRENCE_PRESETS, describeRule } from "@lifepilot/core/recurrence";
import { PRIORITY_LABEL, TASK_STATUSES, TASK_STATUS_LABEL, type TaskPatch, type TaskStatus } from "@lifepilot/core/schemas";
import { addDays, format } from "date-fns";
import { CalendarPlus, ChevronRight, Flag, MoreHorizontal, Plus, Trash2, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useUI } from "@/components/shell/ui-context";
import { Button, IconButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { TaskCheck } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { dueLabel, fromInputs, toDateInput, toTimeInput } from "@/lib/dates";
import { AreaOptions } from "@/components/household/area-options";
import { useAddedBy, useAreas, useCreateTask, useDeleteTask, useGoals, useTask, useUpdateTask } from "@/lib/queries";
import type { SubtaskDTO, TaskDTO } from "@/lib/types";

export function TaskSheet() {
  const { taskId, openTask } = useUI();
  const { data: task, isLoading, isError } = useTask(taskId);
  return (
    <Sheet open={Boolean(taskId)} onOpenChange={(o) => !o && openTask(null)} title={task?.title ?? "Task"}>
      {isLoading ? (
        <div className="flex flex-1 items-center justify-center text-sm text-fg-faint">Loading…</div>
      ) : isError || !task ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="font-display text-xl">This task is gone</p>
          <p className="text-sm text-fg-muted">It was deleted, maybe on another device.</p>
          <Button onClick={() => openTask(null)}>Close</Button>
        </div>
      ) : (
        <TaskEditor key={task.id} task={task} onClose={() => openTask(null)} />
      )}
    </Sheet>
  );
}

function TaskEditor({ task, onClose }: { task: TaskDTO; onClose: () => void }) {
  const update = useUpdateTask();
  const del = useDeleteTask();
  const { openEvent, openTask } = useUI();
  const { data: areas } = useAreas();
  const { data: goals } = useGoals();
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? "");
  const [tagDraft, setTagDraft] = useState("");
  const area = areas?.find((a) => a.id === task.areaId);
  const addedBy = useAddedBy()(task.userId);
  // Goals are private, so only the person who added a task links it to one.
  const showGoal = !addedBy && Boolean(goals?.length || task.goalId);

  useEffect(() => setTitle(task.title), [task.title]);

  const save = (patch: TaskPatch) => update.mutate({ id: task.id, patch });
  const done = task.status === "completed";

  const setDue = (date: string, time: string) => {
    const iso = fromInputs(date, time || null);
    save({ dueAt: iso, dueHasTime: Boolean(time && iso) });
  };
  const postpone = (days: number) => {
    const base = task.dueAt ? new Date(task.dueAt) : new Date();
    const next = addDays(new Date(Math.max(base.getTime(), new Date().setHours(0, 0, 0, 0))), days);
    if (!task.dueHasTime) next.setHours(0, 0, 0, 0);
    save({ dueAt: next.toISOString(), postponed: true });
  };

  return (
    <>
      <header className="flex items-center gap-2 border-b border-line px-5 py-3">
        {task.parentId ? (
          <Button size="sm" variant="ghost" onClick={() => openTask(task.parentId!)}>
            Parent task
          </Button>
        ) : (
          <span className="flex items-center gap-2 text-[13px] text-fg-muted">
            <span className="size-2 rounded-full" style={{ background: area?.color ?? "var(--fg-faint)" }} />
            {area?.name ?? "No area"}
            {area?.householdId ? <Users className="size-3.5 text-fg-faint" aria-label="Shared with your household" /> : null}
            {addedBy ? <span className="text-fg-faint">· added by {addedBy}</span> : null}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Menu>
            <MenuTrigger asChild>
              <IconButton label="More actions" size="sm">
                <MoreHorizontal className="size-4" />
              </IconButton>
            </MenuTrigger>
            <MenuContent>
              <MenuItem
                icon={<CalendarPlus />}
                onSelect={() => {
                  const start = new Date();
                  start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15, 0, 0);
                  openEvent({ title: task.title, taskId: task.id, startsAt: start, endsAt: new Date(start.getTime() + (task.estimateMinutes ?? 60) * 60_000) });
                }}
              >
                Block time on calendar
              </MenuItem>
              {task.status !== "archived" ? (
                <MenuItem onSelect={() => save({ status: "archived" })}>Archive</MenuItem>
              ) : (
                <MenuItem onSelect={() => save({ status: "next" })}>Restore from archive</MenuItem>
              )}
              <MenuSeparator />
              <MenuItem
                danger
                icon={<Trash2 />}
                onSelect={() => {
                  if (window.confirm(`Delete “${task.title}”${task.subtasks.length ? ` and its ${task.subtasks.length} subtasks` : ""}? This can't be undone.`)) {
                    del.mutate(task.id, { onSuccess: onClose });
                  }
                }}
              >
                Delete task
              </MenuItem>
            </MenuContent>
          </Menu>
          <IconButton label="Close" size="sm" onClick={onClose}>
            <X className="size-4" />
          </IconButton>
        </div>
      </header>

      <div className="scrollbar-quiet flex-1 overflow-y-auto px-5 pt-5 pb-8">
        <div className="flex items-start gap-3">
          <div className="pt-2">
            <TaskCheck checked={done} onChange={(v) => save({ status: v ? "completed" : "next" })} label={done ? "Mark as not done" : "Mark as done"} color={area?.color} size={24} />
          </div>
          <textarea
            aria-label="Title"
            value={title}
            rows={1}
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ""))}
            onBlur={() => title.trim() && title !== task.title && save({ title: title.trim() })}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), e.currentTarget.blur())}
            className={cn(
              "field-sizing-content w-full resize-none bg-transparent font-display text-[28px] leading-tight tracking-[-0.015em] outline-none",
              done && "text-fg-muted line-through decoration-1",
            )}
          />
        </div>

        {task.dueAt ? (
          <p className="mt-2 ml-9 text-sm text-fg-muted">
            Due {dueLabel(task.dueAt, task.dueHasTime).replace(/^(Today|Tomorrow|Yesterday)/, (m) => m.toLowerCase())}
            {task.recurrence ? `, ${describeRule(task.recurrence)?.toLowerCase()}` : ""}
            {task.postponeCount >= 2 ? <span className="text-warn">. Postponed {task.postponeCount} times</span> : null}
          </p>
        ) : null}

        <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-4">
          <Field label="Status">
            {(p) => (
              <Select {...p} value={task.status} onChange={(e) => save({ status: e.target.value as TaskStatus })}>
                {TASK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {TASK_STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Priority">
            {(p) => (
              <Select {...p} value={task.priority} onChange={(e) => save({ priority: Number(e.target.value) as 0 | 1 | 2 | 3 })}>
                {([0, 1, 2, 3] as const).map((n) => (
                  <option key={n} value={n}>
                    {PRIORITY_LABEL[n]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Due date">
            {(p) => <Input {...p} type="date" value={toDateInput(task.dueAt)} onChange={(e) => setDue(e.target.value, task.dueHasTime ? toTimeInput(task.dueAt) : "")} />}
          </Field>
          <Field label="Time" hint={!task.dueAt ? "Pick a date first" : undefined}>
            {(p) => (
              <Input
                {...p}
                type="time"
                disabled={!task.dueAt}
                value={task.dueHasTime ? toTimeInput(task.dueAt) : ""}
                onChange={(e) => setDue(toDateInput(task.dueAt), e.target.value)}
              />
            )}
          </Field>
          <Field label="Takes about">
            {(p) => (
              <Select {...p} value={task.estimateMinutes ?? ""} onChange={(e) => save({ estimateMinutes: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Not sure</option>
                {[15, 30, 45, 60, 90, 120, 180, 240].map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? "s" : ""}`}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Repeats">
            {(p) => (
              <Select {...p} value={task.recurrence ?? ""} onChange={(e) => save({ recurrence: e.target.value || null })}>
                {RECURRENCE_PRESETS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
                {task.recurrence && !RECURRENCE_PRESETS.some((r) => r.value === task.recurrence) ? (
                  <option value={task.recurrence}>{describeRule(task.recurrence)}</option>
                ) : null}
              </Select>
            )}
          </Field>
          <Field
            label="Area"
            className={showGoal ? undefined : "col-span-2"}
            hint={task.parentId ? "Subtasks stay in their parent's area" : addedBy ? `${addedBy} added this, so it stays in a shared area` : undefined}
          >
            {(p) => (
              <Select {...p} value={task.areaId ?? ""} disabled={Boolean(task.parentId)} onChange={(e) => save({ areaId: e.target.value || null })}>
                <AreaOptions areas={areas} sharedOnly={Boolean(addedBy)} />
              </Select>
            )}
          </Field>
          {showGoal ? (
            <Field label="Goal">
              {(p) => (
                <Select {...p} value={task.goalId ?? ""} onChange={(e) => save({ goalId: e.target.value || null })}>
                  <option value="">No goal</option>
                  {goals?.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                  {task.goalId && !goals?.some((g) => g.id === task.goalId) ? <option value={task.goalId}>A finished goal</option> : null}
                </Select>
              )}
            </Field>
          ) : null}
        </div>

        {!done ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-fg-faint">Push to</span>
            <Button size="sm" onClick={() => postpone(1)}>Tomorrow</Button>
            <Button size="sm" onClick={() => postpone(7)}>Next week</Button>
            {task.dueAt ? (
              <Button size="sm" variant="ghost" onClick={() => save({ dueAt: null, dueHasTime: false })}>
                Clear date
              </Button>
            ) : null}
          </div>
        ) : null}

        <div className="mt-7">
          <label htmlFor="task-notes" className="text-[13px] font-medium text-fg-muted">
            Notes
          </label>
          <Textarea
            id="task-notes"
            className="mt-1.5"
            value={notes}
            placeholder="Details, links, anything that helps"
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => notes !== (task.notes ?? "") && save({ notes: notes || null })}
          />
        </div>

        <div className="mt-6">
          <p className="text-[13px] font-medium text-fg-muted">Tags</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {task.tags.map((t) => (
              <span key={t} className="inline-flex h-7 items-center gap-1 rounded-full bg-well pr-1 pl-2.5 text-[13px] text-aurora">
                #{t}
                <button
                  type="button"
                  aria-label={`Remove tag ${t}`}
                  onClick={() => save({ tags: task.tags.filter((x) => x !== t) })}
                  className="grid size-5 place-items-center rounded-full text-fg-faint hover:bg-pane hover:text-fg"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const t = tagDraft.trim().replace(/^#/, "").toLowerCase();
                if (t && !task.tags.includes(t)) save({ tags: [...task.tags, t] });
                setTagDraft("");
              }}
            >
              <input
                aria-label="Add a tag"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                placeholder="Add tag"
                className="h-7 w-24 rounded-full bg-transparent px-2.5 text-[13px] outline-none placeholder:text-fg-faint focus:bg-well"
              />
            </form>
          </div>
        </div>

        {!task.parentId ? <Subtasks task={task} areaColor={area?.color} /> : null}

        <p className="mt-10 text-xs text-fg-faint">
          Created {format(new Date(task.createdAt), "d MMM yyyy, HH:mm")}
          {task.completedAt ? `. Completed ${format(new Date(task.completedAt), "d MMM yyyy, HH:mm")}` : ""}
        </p>
      </div>
    </>
  );
}

function Subtasks({ task, areaColor }: { task: TaskDTO; areaColor?: string }) {
  const create = useCreateTask();
  const update = useUpdateTask();
  const { openTask } = useUI();
  const [draft, setDraft] = useState("");
  const doneCount = task.subtasks.filter((s) => s.status === "completed").length;

  return (
    <div className="mt-7">
      <div className="flex items-baseline justify-between">
        <p className="text-[13px] font-medium text-fg-muted">Subtasks</p>
        {task.subtasks.length ? (
          <p className="text-xs text-fg-faint tabular">
            {doneCount} of {task.subtasks.length}
          </p>
        ) : null}
      </div>
      <ul className="mt-2 flex flex-col">
        {task.subtasks.map((s: SubtaskDTO) => (
          <li key={s.id} className="group flex min-h-10 items-center gap-3 rounded-[10px] px-1 hover:bg-well">
            <TaskCheck
              size={18}
              color={areaColor}
              checked={s.status === "completed"}
              label={`Mark “${s.title}” ${s.status === "completed" ? "not done" : "done"}`}
              onChange={(v) => update.mutate({ id: s.id, patch: { status: v ? "completed" : "next" } })}
            />
            <span className={cn("flex-1 text-[15px]", s.status === "completed" && "text-fg-faint line-through")}>{s.title}</span>
            <button
              type="button"
              aria-label={`Open “${s.title}”`}
              onClick={() => openTask(s.id)}
              className="grid size-7 place-items-center rounded-md text-fg-faint opacity-0 group-hover:opacity-100 hover:text-fg focus:opacity-100"
            >
              <ChevronRight className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-1 flex items-center gap-3 px-1"
        onSubmit={(e) => {
          e.preventDefault();
          const t = draft.trim();
          if (!t) return;
          create.mutate({ title: t, parentId: task.id, status: "next" }, { onSuccess: () => setDraft("") });
        }}
      >
        <Plus className="size-[18px] text-fg-faint" />
        <input
          aria-label="Add a subtask"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a subtask"
          className="h-10 flex-1 bg-transparent text-[15px] outline-none placeholder:text-fg-faint"
        />
      </form>
    </div>
  );
}

export function PriorityFlag({ p }: { p: number }) {
  if (!p) return null;
  return <Flag className={cn("size-3.5", p === 3 ? "text-danger" : p === 2 ? "text-sun-deep" : "text-fg-faint")} fill="currentColor" fillOpacity={0.2} aria-label={`${PRIORITY_LABEL[p as 0]} priority`} />;
}
