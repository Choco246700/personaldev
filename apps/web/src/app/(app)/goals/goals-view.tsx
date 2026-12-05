"use client";

import { isDueOn } from "@lifepilot/core/habits";
import { Archive, ArrowLeft, Flag, Plus, Repeat } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { GoalDialog, GoalSheet, GoalTimeline } from "@/components/goals/goals";
import { HabitDialog, HabitRow, todayString } from "@/components/goals/habits";
import { Button } from "@/components/ui/button";
import { Empty, Segmented } from "@/components/ui/misc";
import { useMounted } from "@/lib/use-mounted";
import { useGoals, useHabits } from "@/lib/queries";
import Link from "next/link";
import type { HabitDTO } from "@/lib/types";

type GoalFilter = "active" | "done" | "dropped";

export function GoalsView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const mounted = useMounted();
  const goalId = params.get("goal");
  const openGoal = (id: string | null) => router.replace((id ? `${pathname}?goal=${id}` : pathname) as "/goals", { scroll: false });

  return (
    <div className="mx-auto grid max-w-[1180px] grid-cols-1 gap-3 lg:grid-cols-12">
      {/* Days depend on this device's clock, so wait until it's known. */}
      {mounted ? <HabitsPanel /> : <div className="veil h-72 lg:col-span-12" />}
      {mounted ? <GoalsPanel onOpen={openGoal} /> : <div className="veil h-72 lg:col-span-12" />}
      <GoalSheet id={goalId} onClose={() => openGoal(null)} />
    </div>
  );
}

function HabitsPanel() {
  const [archived, setArchived] = useState(false);
  const { data: habits, isLoading } = useHabits(archived);
  const [editing, setEditing] = useState<HabitDTO | null>(null);
  const [creating, setCreating] = useState(false);
  const today = todayString();
  const dueToday = (habits ?? []).filter((h) => isDueOn(h.schedule, today) && (h.schedule.kind !== "weekly" || (h.stats.week?.done ?? 0) < h.schedule.times || h.recent.includes(today)));
  const doneToday = dueToday.filter((h) => h.recent.includes(today)).length;

  return (
    <section className="veil flex flex-col p-3 sm:p-4 lg:col-span-12" aria-labelledby="habits-h">
      <div className="flex items-start justify-between gap-3 px-3 pt-2 pb-3">
        <div>
          <h1 id="habits-h" className="font-display text-[2rem] leading-none tracking-[-0.02em]">
            {archived ? "Archived habits" : "Habits"}
          </h1>
          {!archived && dueToday.length ? (
            <p className="mt-2 text-[14px] text-fg-muted" aria-live="polite">
              {doneToday === dueToday.length ? "All done for today." : `${doneToday} of ${dueToday.length} done today`}
            </p>
          ) : null}
          {!archived ? (
            <p className="mt-1 text-[13px] text-fg-faint">
              The ones due each day make up your{" "}
              <Link href="/today" className="text-accent hover:underline">
                daily checklist on Today
              </Link>
              .
            </p>
          ) : null}
        </div>
        {!archived ? (
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" />
            New habit
          </Button>
        ) : null}
      </div>

      {isLoading ? (
        <ul aria-busy className="flex flex-col gap-2 px-3">
          {[0, 1, 2].map((i) => <li key={i} className="h-14 animate-pulse rounded-[14px] bg-well" />)}
        </ul>
      ) : habits?.length ? (
        <ul className="@container flex flex-col">
          {habits.map((h) => <HabitRow key={h.id} habit={h} today={today} onEdit={() => setEditing(h)} />)}
        </ul>
      ) : archived ? (
        <p className="px-3 py-6 text-sm text-fg-muted">Nothing archived. Archiving a habit keeps its history out of the way.</p>
      ) : (
        <Empty title="Start with one small habit" icon={<Repeat />}>
          Something you can do in two minutes on a bad day. Tick it off here or from Today, and the streak takes care of itself.
        </Empty>
      )}

      <button type="button" onClick={() => setArchived((a) => !a)} className="mt-auto flex items-center gap-2 px-3 pt-4 pb-1 text-[13px] text-fg-muted hover:text-fg">
        {archived ? <ArrowLeft className="size-4" /> : <Archive className="size-4" />}
        {archived ? "Back to habits" : "Archived habits"}
      </button>

      <HabitDialog open={creating} onOpenChange={setCreating} />
      <HabitDialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} habit={editing} />
    </section>
  );
}

function GoalsPanel({ onOpen }: { onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<GoalFilter>("active");
  const { data: goals, isLoading } = useGoals(filter);
  const [creating, setCreating] = useState(false);

  return (
    <section className="veil flex flex-col p-3 sm:p-4 lg:col-span-12" aria-labelledby="goals-h">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 pt-2 pb-4">
        <h2 id="goals-h" className="font-display text-[2rem] leading-none tracking-[-0.02em]">
          Goals
        </h2>
        <div className="flex items-center gap-2">
          <Segmented<GoalFilter>
            label="Show"
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "active", label: "Active" },
              { value: "done", label: "Reached" },
              { value: "dropped", label: "Dropped" },
            ]}
          />
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" />
            New goal
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div aria-busy className="flex flex-col gap-2 px-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-[12px] bg-well" />)}
        </div>
      ) : goals?.length ? (
        <GoalTimeline goals={goals} onOpen={onOpen} />
      ) : filter === "active" ? (
        <Empty title="Where do you want to be?" icon={<Flag />}>
          Give a goal a target date and it appears on this timeline next to today, so you can see at a glance whether you're keeping pace.
          <div className="mt-4">
            <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
              <Plus className="size-3.5" />
              Set a goal
            </Button>
          </div>
        </Empty>
      ) : (
        <p className="px-3 py-6 text-sm text-fg-muted">{filter === "done" ? "Goals you reach collect here." : "Nothing dropped. Letting a goal go is allowed too."}</p>
      )}

      <GoalDialog open={creating} onOpenChange={setCreating} onCreated={onOpen} />
    </section>
  );
}
