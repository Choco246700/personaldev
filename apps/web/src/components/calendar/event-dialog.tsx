"use client";

import { RECURRENCE_PRESETS, describeRule } from "@lifepilot/core/recurrence";
import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useUI } from "@/components/shell/ui-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Switch } from "@/components/ui/misc";
import { ApiError } from "@/lib/api";
import { fromInputs, toDateInput, toTimeInput } from "@/lib/dates";
import { AreaOptions } from "@/components/household/area-options";
import { useAddedBy, useAreas, useDeleteEvent, useEvent, useSaveEvent } from "@/lib/queries";

const REMIND_OPTIONS = [
  { label: "No reminder", value: "" },
  { label: "At the start", value: "0" },
  { label: "5 minutes before", value: "5" },
  { label: "15 minutes before", value: "15" },
  { label: "30 minutes before", value: "30" },
  { label: "1 hour before", value: "60" },
  { label: "1 day before", value: "1440" },
];

interface Form {
  title: string;
  date: string;
  start: string;
  endDate: string;
  end: string;
  allDay: boolean;
  location: string;
  description: string;
  prepNotes: string;
  participants: string;
  recurrence: string;
  remind: string;
  areaId: string;
}

export function EventDialog() {
  const { eventDraft, openEvent } = useUI();
  const editingId = eventDraft?.id ?? null;
  const { data: existing, isLoading } = useEvent(editingId);
  const { data: areas } = useAreas();
  const addedBy = useAddedBy()(editingId ? existing?.userId : undefined);
  const save = useSaveEvent();
  const del = useDeleteEvent();
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (!eventDraft) return setForm(null);
    if (editingId) {
      if (!existing) return;
      setForm({
        title: existing.title,
        date: toDateInput(existing.startsAt),
        start: toTimeInput(existing.startsAt),
        endDate: toDateInput(existing.endsAt),
        end: toTimeInput(existing.endsAt),
        allDay: existing.allDay,
        location: existing.location ?? "",
        description: existing.description ?? "",
        prepNotes: existing.prepNotes ?? "",
        participants: existing.participants.join(", "),
        recurrence: existing.recurrence ?? "",
        remind: existing.remindMinutesBefore == null ? "" : String(existing.remindMinutesBefore),
        areaId: existing.areaId ?? "",
      });
    } else {
      const s = eventDraft.startsAt ?? (() => {
        const d = new Date();
        d.setMinutes(Math.ceil(d.getMinutes() / 30) * 30, 0, 0);
        return d;
      })();
      const e = eventDraft.endsAt ?? new Date(s.getTime() + 60 * 60_000);
      setForm({
        title: eventDraft.title ?? "",
        date: toDateInput(s.toISOString()),
        start: toTimeInput(s.toISOString()),
        endDate: toDateInput(e.toISOString()),
        end: toTimeInput(e.toISOString()),
        allDay: false,
        location: "",
        description: "",
        prepNotes: "",
        participants: "",
        recurrence: "",
        remind: "15",
        areaId: "",
      });
    }
  }, [eventDraft, editingId, existing]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const close = () => openEvent(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    const startsAt = fromInputs(form.date, form.allDay ? null : form.start);
    let endsAt = fromInputs(form.endDate || form.date, form.allDay ? null : form.end);
    if (!startsAt || !endsAt) return setError("Pick a date for the event.");
    if (form.allDay) endsAt = new Date(new Date(endsAt).getTime() + 86_400_000 - 60_000).toISOString();
    if (new Date(endsAt) < new Date(startsAt)) return setError("The event has to end after it starts.");
    try {
      await save.mutateAsync({
        id: editingId ?? undefined,
        body: {
          title: form.title,
          startsAt,
          endsAt,
          allDay: form.allDay,
          location: form.location || null,
          description: form.description || null,
          prepNotes: form.prepNotes || null,
          participants: form.participants.split(",").map((p) => p.trim()).filter(Boolean),
          recurrence: form.recurrence || null,
          remindMinutesBefore: form.remind === "" ? null : Number(form.remind),
          areaId: form.areaId || null,
          ...(eventDraft?.taskId && !editingId ? { taskId: eventDraft.taskId, kind: "focus" } : {}),
        },
      });
      toast.success(editingId ? "Event updated" : "Added to your calendar", { description: form.title });
      close();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save the event.");
    }
  }

  return (
    <Dialog open={Boolean(eventDraft)} onOpenChange={(o) => !o && close()}>
      <DialogContent title={editingId ? "Edit event" : "New event"} className="w-[min(620px,calc(100vw-24px))]">
        {!form || (editingId && isLoading) ? (
          <p className="py-10 text-center text-sm text-fg-faint">Loading…</p>
        ) : (
          <form onSubmit={submit} className="scrollbar-quiet -mx-6 flex max-h-[68vh] flex-col gap-4 overflow-y-auto px-6">
            {existing?.recurrence && editingId ? (
              <p className="rounded-[12px] bg-well px-3 py-2 text-[13px] text-fg-muted">
                This event repeats ({describeRule(existing.recurrence)?.toLowerCase()}). Changes apply to every occurrence.
              </p>
            ) : null}
            <Field label="Title">{(p) => <Input {...p} required autoFocus value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Dentist, study group, Ama's birthday…" />}</Field>

            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-fg-muted">All day</span>
              <Switch checked={form.allDay} onCheckedChange={(v) => set("allDay", v)} label="All day" />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Starts" className="col-span-2 sm:col-span-1">
                {(p) => <Input {...p} type="date" required value={form.date} onChange={(e) => { set("date", e.target.value); if (!form.endDate || form.endDate < e.target.value) set("endDate", e.target.value); }} />}
              </Field>
              {!form.allDay ? <Field label="At">{(p) => <Input {...p} type="time" required value={form.start} onChange={(e) => set("start", e.target.value)} />}</Field> : null}
              <Field label="Ends" className="col-span-2 sm:col-span-1">
                {(p) => <Input {...p} type="date" required value={form.endDate} min={form.date} onChange={(e) => set("endDate", e.target.value)} />}
              </Field>
              {!form.allDay ? <Field label="At">{(p) => <Input {...p} type="time" required value={form.end} onChange={(e) => set("end", e.target.value)} />}</Field> : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Repeats">
                {(p) => (
                  <Select {...p} value={form.recurrence} onChange={(e) => set("recurrence", e.target.value)}>
                    {RECURRENCE_PRESETS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                    {form.recurrence && !RECURRENCE_PRESETS.some((r) => r.value === form.recurrence) ? <option value={form.recurrence}>{describeRule(form.recurrence)}</option> : null}
                  </Select>
                )}
              </Field>
              <Field label="Remind me">
                {(p) => (
                  <Select {...p} value={form.remind} onChange={(e) => set("remind", e.target.value)}>
                    {REMIND_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </Select>
                )}
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Location">{(p) => <Input {...p} value={form.location} onChange={(e) => set("location", e.target.value)} placeholder="Where" />}</Field>
              <Field label="Area" hint={addedBy ? `${addedBy} added this, so it stays in a shared area` : undefined}>
                {(p) => (
                  <Select {...p} value={form.areaId} onChange={(e) => set("areaId", e.target.value)}>
                    <AreaOptions areas={areas} sharedOnly={Boolean(addedBy)} />
                  </Select>
                )}
              </Field>
            </div>
            <Field label="People" hint="Separate names with commas">{(p) => <Input {...p} value={form.participants} onChange={(e) => set("participants", e.target.value)} />}</Field>
            <Field label="Prepare">{(p) => <Textarea {...p} className="min-h-16" value={form.prepNotes} onChange={(e) => set("prepNotes", e.target.value)} placeholder="What to bring or read beforehand" />}</Field>
            <Field label="Description">{(p) => <Textarea {...p} className="min-h-16" value={form.description} onChange={(e) => set("description", e.target.value)} />}</Field>

            {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

            <div className="sticky bottom-0 -mx-6 mt-1 flex items-center gap-2 border-t border-line bg-[var(--veil)] px-6 py-4 backdrop-blur-xl">
              {editingId ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-danger"
                  onClick={() => {
                    const msg = existing?.recurrence ? "Delete every occurrence of this event?" : `Delete “${form.title}”?`;
                    if (window.confirm(`${msg} This can't be undone.`)) del.mutate(editingId, { onSuccess: close });
                  }}
                >
                  <Trash2 className="size-4" />
                  Delete
                </Button>
              ) : null}
              <div className="ml-auto flex gap-2">
                <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
                <Button type="submit" variant="primary" loading={save.isPending}>{editingId ? "Save changes" : "Add event"}</Button>
              </div>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
