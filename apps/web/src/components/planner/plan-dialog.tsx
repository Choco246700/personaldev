"use client";

import { fmtMinutes } from "@lifepilot/core/planner";
import { format } from "date-fns";
import { Check } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { FlightPath, type Waypoint } from "@/components/sky/flight-path";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/cn";
import { useAcceptPlan, usePlan } from "@/lib/queries";
import type { OccurrenceDTO } from "@/lib/types";

const t = (iso: string) => format(new Date(iso), "H:mm");

export function PlanDialog({
  open,
  onOpenChange,
  dayStart,
  dayEnd,
  events,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  dayStart: Date;
  dayEnd: Date;
  events: OccurrenceDTO[];
}) {
  const { data: plan, isFetching, isError, refetch } = usePlan(open);
  const accept = useAcceptPlan();
  const [excluded, setExcluded] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (open) {
      setExcluded(new Set());
      refetch();
    }
  }, [open, refetch]);

  const key = (b: { taskId: string; part: number }) => `${b.taskId}:${b.part}`;
  const chosen = plan?.blocks.filter((b) => !excluded.has(key(b))) ?? [];

  const waypoints = useMemo<Waypoint[]>(
    () => [
      ...events.filter((e) => !e.allDay).map((e) => ({
        id: e.occurrenceId,
        title: e.title,
        start: new Date(e.occurrenceStart),
        end: new Date(e.occurrenceEnd),
        kind: e.kind === "focus" ? ("focus" as const) : ("event" as const),
      })),
      ...chosen.map((b) => ({
        id: `plan-${key(b)}`,
        title: b.parts > 1 ? `${b.title} (${b.part}/${b.parts})` : b.title,
        start: new Date(b.start),
        end: new Date(b.end),
        kind: "focus" as const,
      })),
    ],
    [events, chosen],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="A plan for the rest of today"
        description={plan ? plan.summary : "Looking at your commitments and what's due…"}
        className="top-[6vh] w-[min(760px,calc(100vw-24px))]"
      >
        {isError ? (
          <div className="py-8 text-center">
            <p className="text-sm text-fg-muted">The plan couldn't be prepared.</p>
            <Button className="mt-3" onClick={() => refetch()}>Try again</Button>
          </div>
        ) : !plan || isFetching ? (
          <div className="grid h-64 place-items-center text-sm text-fg-faint">Planning…</div>
        ) : (
          <div className="flex flex-col">
            <div className="-mx-2 mb-2">
              <FlightPath dayStart={dayStart} dayEnd={dayEnd} now={new Date()} waypoints={waypoints} animate={false} compact />
            </div>

            {plan.blocks.length ? (
              <ul className="scrollbar-quiet -mx-2 max-h-[34vh] overflow-y-auto">
                {plan.blocks.map((b) => {
                  const on = !excluded.has(key(b));
                  return (
                    <li key={key(b)}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() =>
                          setExcluded((s) => {
                            const n = new Set(s);
                            n.has(key(b)) ? n.delete(key(b)) : n.add(key(b));
                            return n;
                          })
                        }
                        className="flex w-full items-start gap-4 rounded-[14px] px-2 py-2.5 text-left transition-colors hover:bg-well"
                      >
                        <span className="w-[86px] shrink-0 pt-0.5 text-[13px] text-fg-muted tabular">
                          {t(b.start)}–{t(b.end)}
                        </span>
                        <span className={cn("min-w-0 flex-1", !on && "opacity-45")}>
                          <span className="block truncate text-[15px] font-medium">
                            {b.title}
                            {b.parts > 1 ? <span className="font-normal text-fg-faint"> part {b.part} of {b.parts}</span> : null}
                          </span>
                          <span className="block text-[13px] text-fg-muted">
                            {b.reason}
                            {b.estimated ? ". No estimate set, so 30 minutes is assumed" : ""}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border-[1.5px] transition-colors",
                            on ? "border-aurora bg-aurora text-white" : "border-line-strong",
                          )}
                        >
                          {on ? <Check className="size-3.5" strokeWidth={3} /> : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {plan.unplanned.length ? (
              <details className="mt-3 rounded-[14px] bg-well px-3 py-2.5">
                <summary className="cursor-pointer text-[13px] font-medium text-fg-muted">
                  {plan.unplanned.length} {plan.unplanned.length === 1 ? "task stays" : "tasks stay"} off today’s plan
                </summary>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {plan.unplanned.map((u) => (
                    <li key={u.taskId} className="text-[13px]">
                      <span className="text-fg">{u.title}</span>
                      <span className="text-fg-faint">. {u.reason}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
              <p className="mr-auto text-[13px] text-fg-muted">
                {fmtMinutes(plan.freeMinutes)} open today. Nothing changes until you add the blocks.
              </p>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Not now</Button>
              <Button
                variant="primary"
                disabled={!chosen.length}
                loading={accept.isPending}
                onClick={() =>
                  accept.mutate(
                    chosen.map((b) => ({ taskId: b.taskId, title: b.title, startsAt: b.start, endsAt: b.end })),
                    {
                      onSuccess: (r) => {
                        toast.success(`${r.created} focus ${r.created === 1 ? "block" : "blocks"} added to your calendar`);
                        onOpenChange(false);
                      },
                    },
                  )
                }
              >
                Add {chosen.length || ""} {chosen.length === 1 ? "block" : "blocks"} to calendar
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
