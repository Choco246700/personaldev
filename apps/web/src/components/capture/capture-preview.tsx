"use client";

import { whenLabel, type CaptureResult, type CaptureWhen } from "@lifepilot/core/capture";
import { fmtMinutes } from "@lifepilot/core/planner";
import { Bell, CalendarClock, Clock3, Flag, HelpCircle, Repeat, StickyNote, Tag } from "lucide-react";
import { Chip } from "@/components/ui/misc";
import { cn } from "@/lib/cn";

const KIND_LABEL = { task: "Task", event: "Event", note: "Note" } as const;

export interface Resolution {
  /** ambiguity id → chosen option index */
  [id: string]: number;
}

/** Apply the user's answers to the parsed result. */
export function resolveWhen(r: CaptureResult, answers: Resolution): CaptureWhen | null {
  let when = r.when;
  for (const a of r.ambiguities) {
    const i = answers[a.id];
    if (i === undefined) continue;
    const chosen = a.options[i]!.when;
    if (!when) {
      when = chosen;
      continue;
    }
    // Combine: weekday/numeric answers decide the day, meridiem decides the hour.
    if (a.id === "meridiem") {
      const s = new Date(when.start);
      s.setHours(chosen.start.getHours(), chosen.start.getMinutes());
      const e = when.end ? new Date(s.getTime() + (when.end.getTime() - when.start.getTime())) : null;
      when = { ...when, start: s, end: e };
    } else {
      const s = new Date(chosen.start);
      s.setHours(when.start.getHours(), when.start.getMinutes());
      const e = when.end ? new Date(s.getTime() + (when.end.getTime() - when.start.getTime())) : null;
      when = { ...when, start: s, end: e };
    }
  }
  return when;
}

export function unanswered(r: CaptureResult | null, answers: Resolution) {
  return r ? r.ambiguities.filter((a) => answers[a.id] === undefined) : [];
}

export function CapturePreview({
  result,
  answers,
  onAnswer,
  now,
  kind,
  onKind,
  extra,
  className,
}: {
  result: CaptureResult;
  answers: Resolution;
  onAnswer: (id: string, index: number) => void;
  now: Date;
  kind?: CaptureResult["kind"];
  onKind?: (k: CaptureResult["kind"]) => void;
  extra?: React.ReactNode;
  className?: string;
}) {
  const k = kind ?? result.kind;
  const when = resolveWhen(result, answers);
  const pending = unanswered(result, answers);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        {onKind ? (
          <div role="radiogroup" aria-label="Save as" className="mr-1 inline-flex rounded-full bg-well p-0.5">
            {(Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={k === key}
                onClick={() => onKind(key)}
                className={cn(
                  "h-6 rounded-full px-2.5 text-xs font-medium transition-colors",
                  k === key ? "bg-pane text-fg shadow-[0_1px_2px_rgb(0_0_0/0.08)]" : "text-fg-muted hover:text-fg",
                )}
              >
                {KIND_LABEL[key]}
              </button>
            ))}
          </div>
        ) : (
          <Chip tone="neutral">
            {k === "note" ? <StickyNote className="size-3" /> : null}
            {KIND_LABEL[k]}
          </Chip>
        )}
        {when && k !== "note" ? (
          <Chip tone={pending.length ? "warn" : "accent"}>
            <CalendarClock className="size-3" />
            {whenLabel(when, now)}
          </Chip>
        ) : null}
        {result.remind && k === "task" ? (
          <Chip tone="sun">
            <Bell className="size-3" />
            Reminder
          </Chip>
        ) : null}
        {result.recurrenceLabel && k !== "note" ? (
          <Chip tone="accent">
            <Repeat className="size-3" />
            {result.recurrenceLabel}
          </Chip>
        ) : null}
        {result.priority > 0 && k === "task" ? (
          <Chip tone={result.priority === 3 ? "danger" : "sun"}>
            <Flag className="size-3" />
            {["", "Low", "Medium", "High"][result.priority]}
          </Chip>
        ) : null}
        {result.estimateMinutes && k !== "note" ? (
          <Chip tone="ok">
            <Clock3 className="size-3" />
            {fmtMinutes(result.estimateMinutes)}
          </Chip>
        ) : null}
        {result.tags.map((t) => (
          <Chip key={t} className="text-aurora">
            <Tag className="size-3" />
            {t}
          </Chip>
        ))}
        {extra}
      </div>

      {pending.map((a) => (
        <div key={a.id} role="group" aria-label={a.question} className="flex flex-wrap items-center gap-2 rounded-[14px] bg-sun/14 px-3 py-2.5">
          <HelpCircle className="size-4 shrink-0 text-sun-deep" />
          <span className="mr-1 text-sm font-medium">{a.question}</span>
          {a.options.map((o, i) => (
            <button
              key={o.label}
              type="button"
              onClick={() => onAnswer(a.id, i)}
              className="h-7 rounded-full bg-pane px-3 text-[13px] font-medium shadow-[0_1px_2px_rgb(0_0_0/0.06)] transition-transform hover:-translate-y-px active:translate-y-0"
            >
              {o.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
