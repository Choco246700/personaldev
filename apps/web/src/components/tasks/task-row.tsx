"use client";

import { describeRule } from "@lifepilot/core/recurrence";
import { fmtMinutes } from "@lifepilot/core/planner";
import { AlignLeft, ListChecks, Repeat, Users } from "lucide-react";
import { useUI } from "@/components/shell/ui-context";
import { TaskCheck } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { dueLabel, dueTone } from "@/lib/dates";
import { useAddedBy, useUpdateTask } from "@/lib/queries";
import type { AreaDTO, TaskDTO } from "@/lib/types";
import { PriorityFlag } from "./task-sheet";

const TONE = {
  overdue: "text-danger",
  today: "text-accent",
  soon: "text-[color-mix(in_oklab,var(--color-sun-deep)_85%,var(--fg))]",
  later: "text-fg-faint",
};

export function TaskRow({ task, areas, hideDue, dense }: { task: TaskDTO; areas?: AreaDTO[]; hideDue?: boolean; dense?: boolean }) {
  const { openTask } = useUI();
  const update = useUpdateTask();
  const area = areas?.find((a) => a.id === task.areaId);
  const addedBy = useAddedBy()(task.userId);
  const done = task.status === "completed";
  const subDone = task.subtasks.filter((s) => s.status === "completed").length;

  return (
    <li
      className={cn(
        "group relative flex cursor-default items-start gap-3 rounded-[14px] px-3 transition-colors hover:bg-well",
        dense ? "py-2" : "py-2.5",
      )}
      onClick={() => openTask(task.id)}
    >
      <div className="pt-[1px]">
        <TaskCheck
          checked={done}
          color={area?.color}
          label={done ? `Mark “${task.title}” not done` : `Mark “${task.title}” done`}
          onChange={(v) => update.mutate({ id: task.id, patch: { status: v ? "completed" : "next" } })}
        />
      </div>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openTask(task.id);
          }}
          className={cn(
            "block max-w-full truncate text-left text-[15px] leading-[22px] outline-none after:absolute after:inset-0 after:rounded-[14px] focus-visible:after:outline-2 focus-visible:after:outline-accent",
            done && "text-fg-faint line-through decoration-1",
          )}
        >
          {task.title}
        </button>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-fg-faint empty:hidden">
          {!hideDue && task.dueAt && !done ? (
            <span className={cn("tabular", TONE[dueTone(task.dueAt, task.dueHasTime)])}>{dueLabel(task.dueAt, task.dueHasTime)}</span>
          ) : null}
          {hideDue && task.dueAt && task.dueHasTime && !done ? (
            <span className="tabular text-accent">{dueLabel(task.dueAt, true).split(", ")[1]}</span>
          ) : null}
          {task.recurrence ? (
            <span className="inline-flex items-center gap-1" title={describeRule(task.recurrence) ?? undefined}>
              <Repeat className="size-3" />
              <span className="sr-only">{describeRule(task.recurrence)}</span>
            </span>
          ) : null}
          {task.subtasks.length ? (
            <span className="inline-flex items-center gap-1 tabular">
              <ListChecks className="size-3.5" />
              {subDone}/{task.subtasks.length}
            </span>
          ) : null}
          {task.estimateMinutes ? <span className="tabular">{fmtMinutes(task.estimateMinutes)}</span> : null}
          {task.notes ? <AlignLeft className="size-3.5" aria-label="Has notes" /> : null}
          {task.tags.map((t) => (
            <span key={t} className="text-aurora/80">#{t}</span>
          ))}
          {area ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full" style={{ background: area.color }} />
              {area.name}
              {area.householdId ? <Users className="size-3" aria-label="shared" /> : null}
            </span>
          ) : null}
          {addedBy ? <span>{addedBy}</span> : null}
        </div>
      </div>
      <div className="pt-1">
        <PriorityFlag p={task.priority} />
      </div>
    </li>
  );
}
