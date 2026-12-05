"use client";

import { parseCapture, type CaptureKind } from "@lifepilot/core/capture";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog as D } from "radix-ui";
import { CornerDownLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useUI } from "@/components/shell/ui-context";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/misc";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { AreaOptions } from "@/components/household/area-options";
import { useAreas, usePreferences } from "@/lib/queries";
import { CaptureInput } from "./capture-input";
import { CapturePreview, resolveWhen, unanswered, type Resolution } from "./capture-preview";

const EXAMPLES = [
  "Remind me to submit my assignment next Thursday",
  "Lunch with Ama friday 1pm-2pm",
  "Pay electricity bill every month #home",
  "Revise chapter 4 tomorrow for 90m p1",
  "idea: a reading list for the holidays",
];

export function CaptureDialog() {
  const { capture, closeCapture, openTask } = useUI();
  const { data: prefs } = usePreferences();
  const { data: areas } = useAreas();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [answers, setAnswers] = useState<Resolution>({});
  const [kindOverride, setKindOverride] = useState<CaptureKind | null>(null);
  const [areaId, setAreaId] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (capture.open) {
      setText(capture.text);
      setAnswers({});
      setKindOverride(null);
      setNow(new Date());
    }
  }, [capture.open, capture.text]);

  const result = useMemo(
    () => (text.trim() ? parseCapture(text, { now, dateOrder: prefs?.dateOrder, weekStartsOn: prefs?.weekStartsOn }) : null),
    [text, now, prefs?.dateOrder, prefs?.weekStartsOn],
  );
  // New text can change which questions exist; drop stale answers.
  useEffect(() => {
    setAnswers((a) => Object.fromEntries(Object.entries(a).filter(([id]) => result?.ambiguities.some((x) => x.id === id))));
  }, [result]);

  const kind = kindOverride ?? result?.kind ?? "task";
  const pending = unanswered(result, answers);
  const when = result ? resolveWhen(result, answers) : null;
  const needsDate = (kind === "event" || (kind === "task" && result?.remind)) && !when;
  const blockedReason = !result?.title
    ? kind === "note" && text.trim()
      ? null
      : "Type something to capture"
    : pending.length
      ? "Answer the question above first"
      : needsDate
        ? kind === "event"
          ? "Add a day and time for the event"
          : "Say when to remind you"
        : null;

  async function save() {
    if (!result || blockedReason || saving) return;
    setSaving(true);
    try {
      let undo: (() => Promise<unknown>) | null = null;
      let label = "";
      let openId: string | null = null;
      if (kind === "note") {
        // A captured note is one line: it becomes the title, which is what the notes list shows. Kept as typed
        // (dates and all), minus the prefix and the #tags, which are saved as tags.
        const said = text
          .replace(/^\s*(note|idea|thought)\s*:\s*/i, "")
          .replace(/(^|\s)#[\p{L}\p{N}_-]+/gu, " ")
          .replace(/\s+/g, " ")
          .trim();
        const title = (said.charAt(0).toUpperCase() + said.slice(1)).slice(0, 300);
        const { note } = await api<{ note: { id: string } }>("/notes", { body: { title, body: "", tags: result.tags, areaId: areaId || null } });
        undo = () => api(`/notes/${note.id}`, { method: "DELETE" });
        label = "Note saved";
      } else if (kind === "event") {
        const start = when!.start;
        const end = when!.end ?? new Date(start.getTime() + (result.estimateMinutes ?? 60) * 60_000);
        const { event } = await api<{ event: { id: string } }>("/events", {
          body: {
            title: result.title,
            startsAt: start.toISOString(),
            endsAt: end.toISOString(),
            allDay: !when!.hasTime,
            recurrence: result.recurrence,
            areaId: areaId || null,
          },
        });
        undo = () => api(`/events/${event.id}`, { method: "DELETE" });
        label = "Added to your calendar";
      } else {
        const { task } = await api<{ task: { id: string } }>("/tasks", {
          body: {
            title: result.title,
            dueAt: when?.start.toISOString() ?? null,
            dueHasTime: when?.hasTime ?? false,
            priority: result.priority,
            tags: result.tags,
            estimateMinutes: result.estimateMinutes,
            recurrence: result.recurrence,
            areaId: areaId || null,
          },
        });
        if (result.remind && when) {
          const at = new Date(when.start);
          if (!when.hasTime) at.setHours(9, 0, 0, 0);
          await api("/reminders", {
            body: { title: result.title, remindAt: at.toISOString(), taskId: task.id, category: "deadline", recurrence: result.recurrence },
          });
        }
        undo = () => api(`/tasks/${task.id}`, { method: "DELETE" });
        openId = task.id;
        label = result.remind ? "Task and reminder saved" : "Task saved";
      }
      qc.invalidateQueries();
      toast.success(label, {
        description: kind === "note" ? undefined : result.title,
        action: {
          label: "Undo",
          onClick: async () => {
            await undo?.();
            qc.invalidateQueries();
          },
        },
        cancel: openId ? { label: "Open", onClick: () => openTask(openId) } : undefined,
      });
      setText("");
      setAnswers({});
      setKindOverride(null);
      closeCapture();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Couldn't save that. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <D.Root open={capture.open} onOpenChange={(o) => !o && closeCapture()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-[rgb(8_12_32/0.28)] backdrop-blur-[3px]" />
        <D.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
            const len = inputRef.current?.value.length ?? 0;
            inputRef.current?.setSelectionRange(len, len);
          }}
          className="veil fixed top-[14vh] left-1/2 z-50 w-[min(680px,calc(100vw-20px))] -translate-x-1/2 overflow-hidden outline-none data-[state=open]:animate-[rise_.26s_var(--ease-glide)]"
        >
          <D.Title className="sr-only">Capture</D.Title>
          <div className="px-6 pt-6 pb-4">
            <CaptureInput
              ref={inputRef}
              value={text}
              onChange={setText}
              result={result}
              onSubmit={save}
              onEscape={closeCapture}
              placeholder="What's on your mind?"
              ariaLabel="Describe a task, event or note"
            />
            {result ? (
              <CapturePreview
                className="mt-4"
                result={result}
                answers={answers}
                onAnswer={(id, i) => {
                  setAnswers((a) => ({ ...a, [id]: i }));
                  // The answered question disappears; keep typing and Enter working.
                  requestAnimationFrame(() => inputRef.current?.focus());
                }}
                now={now}
                kind={kind}
                onKind={setKindOverride}
                extra={
                  areas?.length ? (
                    <select
                      aria-label="Area"
                      value={areaId}
                      onChange={(e) => setAreaId(e.target.value)}
                      className="h-6 rounded-full bg-well px-2 text-xs font-medium text-fg-muted outline-none"
                    >
                      <AreaOptions areas={areas} />
                    </select>
                  ) : null
                }
              />
            ) : (
              <div className="mt-4 flex flex-col gap-1">
                <p className="mb-1 text-[13px] text-fg-faint">Write it the way you'd say it. For example:</p>
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => {
                      setText(ex);
                      inputRef.current?.focus();
                    }}
                    className="-mx-2 rounded-lg px-2 py-1 text-left text-sm text-fg-muted transition-colors hover:bg-well hover:text-fg"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-line bg-well/50 px-6 py-3">
            <p className={cn("text-[13px]", blockedReason && text.trim() ? "text-fg-muted" : "text-fg-faint")}>
              {text.trim() && blockedReason ? blockedReason : (
                <span className="inline-flex items-center gap-1.5">
                  <Kbd>#</Kbd> tag <Kbd>!</Kbd> priority <span className="max-sm:hidden">“for 30m” sets a duration</span>
                </span>
              )}
            </p>
            <Button variant="primary" size="sm" onClick={save} loading={saving} disabled={Boolean(blockedReason)}>
              Save
              <CornerDownLeft className="size-3.5 opacity-70" />
            </Button>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
