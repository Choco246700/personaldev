"use client";

import { parseCapture } from "@lifepilot/core/capture";
import { TASK_VIEW_LABEL, type TaskView } from "@lifepilot/core/schemas";
import { addDays, endOfWeek, format, isSameDay, startOfDay } from "date-fns";
import { CheckCheck, Inbox, Plus, Search, Sun, Users } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { CaptureInput } from "@/components/capture/capture-input";
import { CapturePreview, resolveWhen, unanswered, type Resolution } from "@/components/capture/capture-preview";
import { TaskRow } from "@/components/tasks/task-row";
import { Empty } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { useMounted } from "@/lib/use-mounted";
import { useAreas, useCreateTask, useCreateReminder, usePreferences, useTasks } from "@/lib/queries";
import type { TaskDTO } from "@/lib/types";

const VIEWS: TaskView[] = ["today", "upcoming", "inbox", "all", "someday", "completed"];

const EMPTY: Record<TaskView, { title: string; body: string }> = {
  today: { title: "Nothing due today", body: "Add something below, or look at what's coming up." },
  upcoming: { title: "Nothing scheduled ahead", body: "Tasks with a future date show up here, grouped by when they're due." },
  inbox: { title: "Inbox zero", body: "Anything you capture without a date lands here until you give it one." },
  all: { title: "No open tasks", body: "Everything's done. Add the next thing when it comes to mind." },
  someday: { title: "No someday tasks", body: "Sorted tasks without a date wait here for the right moment." },
  overdue: { title: "Nothing overdue", body: "You're on top of things." },
  completed: { title: "Nothing completed yet", body: "Finished tasks are kept here so you can see what you've done." },
};

function bucket(t: TaskDTO, now: Date, view: TaskView): string {
  if (view === "completed") {
    const d = new Date(t.completedAt ?? t.updatedAt);
    return isSameDay(d, now) ? "Today" : isSameDay(d, addDays(now, -1)) ? "Yesterday" : format(d, "EEEE d MMMM");
  }
  if (view === "inbox" || view === "someday") return "";
  if (!t.dueAt) return "No date";
  const d = new Date(t.dueAt);
  const today = startOfDay(now);
  if (t.dueHasTime ? d < now && !isSameDay(d, now) : d < today) return "Overdue";
  if (isSameDay(d, now)) return "Today";
  if (isSameDay(d, addDays(today, 1))) return "Tomorrow";
  if (d <= endOfWeek(now, { weekStartsOn: 1 })) return format(d, "EEEE");
  if (d < addDays(today, 14)) return "Next week";
  return format(d, "MMMM yyyy");
}

export function TasksView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const view = (VIEWS.includes(params.get("view") as TaskView) ? params.get("view") : "today") as TaskView;
  const areaId = params.get("area") ?? undefined;
  const [q, setQ] = useState("");
  const mounted = useMounted();

  const { data: areas } = useAreas();
  const { data: tasks, isLoading } = useTasks(view, { areaId, q: q.trim() || undefined });
  const now = useMemo(() => new Date(), [tasks]); // refresh buckets when data changes

  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    router.replace(`${pathname}?${p}` as "/tasks");
  };

  const groups = useMemo(() => {
    const map = new Map<string, TaskDTO[]>();
    for (const t of tasks ?? []) {
      const b = mounted ? bucket(t, now, view) : "";
      map.set(b, [...(map.get(b) ?? []), t]);
    }
    const order = ["Overdue", "Today", "Tomorrow"];
    return [...map.entries()].sort(([a], [b]) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (a === "No date") return 1;
      if (b === "No date") return -1;
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return 0;
    });
  }, [tasks, view, now, mounted]);

  const area = areas?.find((a) => a.id === areaId);
  const count = tasks?.length ?? 0;

  return (
    <div className="veil mx-auto flex min-h-[calc(100dvh-110px)] max-w-[980px] flex-col px-3 pt-6 pb-10 sm:px-6 sm:pt-8">
      <header className="flex flex-wrap items-end justify-between gap-4 px-3">
        <div>
          <h1 className="font-display text-display">{area ? area.name : TASK_VIEW_LABEL[view]}</h1>
          <p className="mt-1 text-sm text-fg-muted">
            {isLoading ? " " : count === 0 ? "Nothing here" : `${count} ${view === "completed" ? "completed" : count === 1 ? "task" : "tasks"}`}
            {area ? `, ${TASK_VIEW_LABEL[view].toLowerCase()}` : ""}
          </p>
        </div>
        <label className="well flex h-10 w-full items-center gap-2 px-3 sm:w-64">
          <Search className="size-4 text-fg-faint" />
          <span className="sr-only">Filter tasks</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" className="flex-1 bg-transparent text-sm outline-none placeholder:text-fg-faint" />
        </label>
      </header>

      <nav aria-label="Task views" className="scrollbar-quiet mt-6 -mx-3 flex gap-1 overflow-x-auto px-6 pb-1">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            aria-current={v === view ? "page" : undefined}
            onClick={() => setParam("view", v)}
            className={cn(
              "h-9 shrink-0 rounded-full px-4 text-[14px] font-medium transition-colors",
              v === view ? "bg-fg text-[var(--fg-inverse)]" : "text-fg-muted hover:bg-well hover:text-fg",
            )}
          >
            {TASK_VIEW_LABEL[v]}
          </button>
        ))}
      </nav>

      {areas?.length ? (
        <div className="mt-3 flex flex-wrap gap-1.5 px-3">
          <AreaChip active={!areaId} onClick={() => setParam("area", null)}>Every area</AreaChip>
          {areas.map((a) => (
            <AreaChip key={a.id} active={a.id === areaId} color={a.color} onClick={() => setParam("area", a.id === areaId ? null : a.id)}>
              {a.name}
              {a.householdId ? <Users className="size-3 text-fg-faint" aria-label="shared" /> : null}
            </AreaChip>
          ))}
        </div>
      ) : null}

      {view !== "completed" ? <InlineAdd view={view} areaId={areaId} /> : null}

      <div className="mt-2 flex-1">
        {isLoading ? (
          <ul className="flex flex-col gap-2 px-3 pt-4">
            {[0, 1, 2, 3].map((i) => <li key={i} className="h-11 animate-pulse rounded-[12px] bg-well" />)}
          </ul>
        ) : count === 0 ? (
          <Empty
            title={q ? `Nothing matches “${q}”` : EMPTY[view].title}
            icon={view === "inbox" ? <Inbox /> : view === "completed" ? <CheckCheck /> : <Sun />}
          >
            {q ? "Try another word, or clear the filter." : EMPTY[view].body}
          </Empty>
        ) : (
          groups.map(([label, items]) => (
            <section key={label || "all"} className="mt-5 first:mt-3" aria-label={label || TASK_VIEW_LABEL[view]}>
              {label ? (
                <h2 className={cn("flex items-baseline gap-2 px-3 pb-1 text-[13px] font-semibold", label === "Overdue" ? "text-danger" : "text-fg-muted")}>
                  {label}
                  <span className="font-normal text-fg-faint tabular">{items.length}</span>
                </h2>
              ) : null}
              <ul className="flex flex-col">
                {items.map((t) => <TaskRow key={t.id} task={t} areas={areas} hideDue={label === "Today" && !t.dueHasTime} />)}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

function AreaChip({ active, color, onClick, children }: { active: boolean; color?: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors",
        active ? "bg-pane text-fg shadow-[inset_0_0_0_1px_var(--line-strong)]" : "text-fg-muted hover:bg-well",
      )}
    >
      {color ? <span className="size-2 rounded-full" style={{ background: color }} /> : null}
      {children}
    </button>
  );
}

/** Add a task by describing it. Defaults follow the view: today's list gives today's date, an area filter gives that area. */
function InlineAdd({ view, areaId }: { view: TaskView; areaId?: string }) {
  const [text, setText] = useState("");
  const [answers, setAnswers] = useState<Resolution>({});
  const { data: prefs } = usePreferences();
  const create = useCreateTask();
  const remind = useCreateReminder();
  const ref = useRef<HTMLTextAreaElement>(null);
  const now = useMemo(() => new Date(), [text === ""]);
  const result = useMemo(
    () => (text.trim() ? parseCapture(text, { now, dateOrder: prefs?.dateOrder, weekStartsOn: prefs?.weekStartsOn }) : null),
    [text, now, prefs?.dateOrder, prefs?.weekStartsOn],
  );
  const pending = unanswered(result, answers);

  function submit() {
    if (!result?.title || pending.length || create.isPending) return;
    let when = resolveWhen(result, answers);
    if (!when && view === "today") when = { start: startOfDay(new Date()), end: null, hasTime: false };
    create.mutate(
      {
        title: result.title,
        dueAt: when?.start.toISOString() ?? null,
        dueHasTime: when?.hasTime ?? false,
        priority: result.priority,
        tags: result.tags,
        estimateMinutes: result.estimateMinutes,
        recurrence: result.recurrence,
        areaId: areaId ?? null,
        status: view === "someday" ? "next" : "inbox",
      },
      {
        onSuccess: (task) => {
          if (result.remind && when) {
            const at = new Date(when.start);
            if (!when.hasTime) at.setHours(9, 0, 0, 0);
            remind.mutate({ title: result.title, remindAt: at.toISOString(), taskId: task.id, category: "deadline" });
          }
          setText("");
          setAnswers({});
          ref.current?.focus();
        },
      },
    );
  }

  return (
    <div className="mx-0 mt-5 rounded-[18px] bg-well px-4 py-3 transition-shadow focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent)_12%,transparent)] sm:mx-3">
      <div className="flex items-start gap-3">
        <Plus className="mt-[3px] size-[18px] shrink-0 text-fg-faint" />
        <CaptureInput
          ref={ref}
          size="md"
          className="flex-1"
          value={text}
          onChange={(v) => {
            setText(v);
            if (!v) setAnswers({});
          }}
          result={result}
          onSubmit={submit}
          onEscape={() => setText("")}
          placeholder={view === "today" ? "Add a task for today" : view === "inbox" ? "Add to inbox" : "Add a task, like “call the bank friday 10am”"}
          ariaLabel="Add a task"
        />
      </div>
      {result && (result.when || result.tags.length || result.priority || result.recurrence || result.ambiguities.length || result.estimateMinutes) ? (
        <CapturePreview className="mt-2.5 ml-[30px]" result={result} answers={answers} onAnswer={(id, i) => { setAnswers((a) => ({ ...a, [id]: i })); requestAnimationFrame(() => ref.current?.focus()); }} now={now} kind="task" />
      ) : null}
    </div>
  );
}
