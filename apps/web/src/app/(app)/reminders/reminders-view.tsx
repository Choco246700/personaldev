"use client";

import { parseCapture } from "@lifepilot/core/capture";
import { RECURRENCE_PRESETS, describeRule } from "@lifepilot/core/recurrence";
import { REMINDER_CATEGORIES, type ReminderCategory } from "@lifepilot/core/schemas";
import { addDays, format, isSameDay, startOfDay } from "date-fns";
import { Bell, BellRing, Check, Clock, MoreHorizontal, Plus, Repeat, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useDeviceNotifications } from "@/components/notifications/use-device-notifications";
import { useUI } from "@/components/shell/ui-context";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Empty } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { fromInputs, timeLabel, toDateInput, toTimeInput } from "@/lib/dates";
import { useMounted } from "@/lib/use-mounted";
import { useCreateReminder, useDeleteReminder, usePreferences, useReminderAction, useReminders, useUpdatePreferences } from "@/lib/queries";
import type { ReminderDTO } from "@/lib/types";

const CATEGORY_LABEL: Record<ReminderCategory, string> = {
  general: "General",
  appointment: "Appointment",
  deadline: "Deadline",
  bill: "Bill or payment",
  renewal: "Renewal",
  birthday: "Birthday",
  goal: "Goal",
};

export function RemindersView() {
  const mounted = useMounted();
  const { data, isLoading } = useReminders();
  const [dialog, setDialog] = useState<{ open: boolean; edit?: ReminderDTO }>({ open: false });
  const fired = data?.active.filter((r) => r.status === "fired") ?? [];
  const pending = data?.active.filter((r) => r.status === "pending") ?? [];

  const groups = new Map<string, ReminderDTO[]>();
  if (mounted) {
    for (const r of pending) {
      const d = new Date(r.remindAt);
      const now = new Date();
      const k = isSameDay(d, now) ? "Today" : isSameDay(d, addDays(now, 1)) ? "Tomorrow" : d < addDays(startOfDay(now), 7) ? format(d, "EEEE") : format(d, "EEEE d MMMM");
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
  }

  return (
    <div className="veil mx-auto flex min-h-[calc(100dvh-110px)] max-w-220 flex-col px-3 pt-6 pb-10 sm:px-6 sm:pt-8">
      <header className="flex flex-wrap items-end justify-between gap-4 px-3">
        <div>
          <h1 className="font-display text-display">Reminders</h1>
          <p className="mt-1 text-sm text-fg-muted">The few things worth an interruption.</p>
        </div>
        <Button variant="primary" onClick={() => setDialog({ open: true })}>
          <Plus className="size-4" />
          New reminder
        </Button>
      </header>

      <NotificationPrompt />

      {isLoading || !mounted ? (
        <ul className="mt-6 flex flex-col gap-2 px-3">
          {[0, 1, 2].map((i) => <li key={i} className="h-12 animate-pulse rounded-[12px] bg-well" />)}
        </ul>
      ) : !fired.length && !pending.length ? (
        <Empty title="No reminders set" icon={<Bell />}>
          Add one for a bill, a renewal or a birthday. Reminders also appear when you capture “remind me to…”.
        </Empty>
      ) : null}

      {fired.length ? (
        <section className="mt-6" aria-labelledby="attention">
          <h2 id="attention" className="flex items-center gap-2 px-3 pb-2 text-[13px] font-semibold text-sun-deep">
            <BellRing className="size-4" />
            Needs your attention
          </h2>
          <ul className="flex flex-col gap-1.5">
            {fired.map((r) => <ReminderRow key={r.id} r={r} attention onEdit={() => setDialog({ open: true, edit: r })} />)}
          </ul>
        </section>
      ) : null}

      {[...groups.entries()].map(([label, items]) => (
        <section key={label} className="mt-6" aria-label={label}>
          <h2 className="px-3 pb-1 text-[13px] font-semibold text-fg-muted">{label}</h2>
          <ul className="flex flex-col">
            {items.map((r) => <ReminderRow key={r.id} r={r} onEdit={() => setDialog({ open: true, edit: r })} />)}
          </ul>
        </section>
      ))}

      {data?.history.length ? (
        <details className="mt-8 px-3">
          <summary className="cursor-pointer text-[13px] text-fg-muted">Recently handled</summary>
          <ul className="mt-2 flex flex-col">
            {data.history.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-1.5 text-sm text-fg-faint">
                <Check className="size-3.5" />
                <span className="flex-1 truncate">{r.title}</span>
                <span className="text-xs">{r.status === "done" ? "Done" : "Dismissed"}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <ReminderDialog open={dialog.open} edit={dialog.edit} onOpenChange={(o) => setDialog({ open: o })} />
    </div>
  );
}

function ReminderRow({ r, attention, onEdit }: { r: ReminderDTO; attention?: boolean; onEdit: () => void }) {
  const act = useReminderAction();
  const del = useDeleteReminder();
  const { openTask } = useUI();
  const at = new Date(r.remindAt);
  const tomorrow9 = () => {
    const d = addDays(startOfDay(new Date()), 1);
    d.setHours(9);
    return d.toISOString();
  };

  return (
    <li className={cn("group flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] px-3 py-2.5 sm:flex-nowrap", attention ? "bg-sun/12" : "hover:bg-well")}>
      <span className="w-16 shrink-0 text-[13px] text-fg-muted tabular">{attention ? format(at, "H:mm") : timeLabel(at)}</span>
      <button type="button" onClick={r.taskId ? () => openTask(r.taskId!) : onEdit} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[15px]">{r.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-fg-faint">
          {r.category !== "general" ? <span>{CATEGORY_LABEL[r.category]}</span> : null}
          {r.recurrence ? (
            <span className="inline-flex items-center gap-1">
              <Repeat className="size-3" />
              {describeRule(r.recurrence)}
            </span>
          ) : null}
          {r.eventId && r.offsetMinutes != null ? <span>{r.offsetMinutes === 0 ? "When the event starts" : `${r.offsetMinutes} min before the event`}</span> : null}
          {r.taskId ? <span>Linked to a task</span> : null}
          {r.snoozeCount ? <span>Snoozed {r.snoozeCount}×</span> : null}
        </span>
      </button>
      {attention ? (
        // On a phone the buttons go under the title, so the title isn't squeezed to a word.
        <div className="flex basis-full items-center gap-1 pl-19 sm:basis-auto sm:pl-0">
          <Button size="sm" variant="primary" onClick={() => act.mutate({ id: r.id, action: "done" })}>Done</Button>
          <Menu>
            <MenuTrigger asChild>
              <Button size="sm" variant="secondary">
                <Clock className="size-3.5" />
                Snooze
              </Button>
            </MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => act.mutate({ id: r.id, action: "snooze", minutes: 10 })}>10 minutes</MenuItem>
              <MenuItem onSelect={() => act.mutate({ id: r.id, action: "snooze", minutes: 60 })}>1 hour</MenuItem>
              <MenuItem onSelect={() => act.mutate({ id: r.id, action: "reschedule", remindAt: tomorrow9() })}>Tomorrow at 9 am</MenuItem>
            </MenuContent>
          </Menu>
          <IconButton size="sm" label="Dismiss" onClick={() => act.mutate({ id: r.id, action: "dismiss" })}>
            <span aria-hidden className="text-lg leading-none">×</span>
          </IconButton>
        </div>
      ) : (
        <Menu>
          <MenuTrigger asChild>
            <IconButton size="sm" label={`Options for ${r.title}`} className="opacity-60 group-hover:opacity-100">
              <MoreHorizontal className="size-4" />
            </IconButton>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={onEdit}>Change time</MenuItem>
            <MenuItem onSelect={() => act.mutate({ id: r.id, action: "done" })}>Mark done</MenuItem>
            <MenuSeparator />
            <MenuItem danger icon={<Trash2 />} onSelect={() => del.mutate(r.id, { onSuccess: () => toast.success("Reminder deleted") })}>
              Delete
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
    </li>
  );
}

/** Offers notifications on this device until they're on (or the device can't have them). */
function NotificationPrompt() {
  const { data: prefs } = usePreferences();
  const update = useUpdatePreferences();
  const mounted = useMounted();
  const device = useDeviceNotifications();
  if (!mounted || !prefs || !device.loaded) return null;

  let text: string;
  let action: React.ReactNode = null;
  if (device.configured) {
    if (device.state === "on" || device.state === "unsupported") return null;
    text =
      device.state === "needs-install"
        ? "To get reminders on this iPhone even when LifePilot is closed, add it to your Home Screen: tap Share, then “Add to Home Screen”. Turn notifications on from there."
        : device.state === "denied"
          ? "Notifications are blocked for LifePilot here. Allow them in your browser’s site settings (on a phone: Settings → Notifications) to get reminders when LifePilot is closed."
          : "Get reminders on this device even when LifePilot is closed. Quiet hours are respected.";
    if (device.state === "off")
      action = (
        <Button size="sm" variant="primary" loading={device.busy} onClick={() => void device.turnOn()}>
          Turn on
        </Button>
      );
  } else {
    if (typeof Notification === "undefined" || (prefs.browserNotifications && Notification.permission === "granted")) return null;
    const denied = Notification.permission === "denied";
    text = denied
      ? "Browser notifications are blocked for this site. Allow them in your browser's site settings to get reminders while you're in another tab."
      : "Get reminders as browser notifications while LifePilot is open in any tab. Quiet hours are respected.";
    if (!denied)
      action = (
        <Button
          size="sm"
          variant="primary"
          onClick={async () => {
            const p = await Notification.requestPermission();
            if (p === "granted") {
              update.mutate({ browserNotifications: true });
              toast.success("Browser notifications are on");
            }
          }}
        >
          Turn on
        </Button>
      );
  }
  return (
    <div className="mx-3 mt-6 flex flex-wrap items-center gap-3 rounded-2xl bg-well px-4 py-3">
      <BellRing className="size-5 text-accent" />
      <p className="flex-1 text-sm text-fg-muted">{text}</p>
      {action}
    </div>
  );
}

function ReminderDialog({ open, edit, onOpenChange }: { open: boolean; edit?: ReminderDTO; onOpenChange: (o: boolean) => void }) {
  const create = useCreateReminder();
  const act = useReminderAction();
  const { data: prefs } = usePreferences();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const [category, setCategory] = useState<ReminderCategory>("general");
  const [recurrence, setRecurrence] = useState("");
  const [notes, setNotes] = useState("");
  const [touched, setTouched] = useState(false);

  const reset = () => {
    setTitle(edit?.title ?? "");
    setDate(edit ? toDateInput(edit.remindAt) : format(addDays(new Date(), 1), "yyyy-MM-dd"));
    setTime(edit ? toTimeInput(edit.remindAt) : "09:00");
    setCategory(edit?.category ?? "general");
    setRecurrence(edit?.recurrence ?? "");
    setNotes(edit?.notes ?? "");
    setTouched(false);
  };

  useEffect(() => {
    if (open) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, edit?.id]);

  // Typing "Renew passport 12 Jan 9am" fills in the date and time.
  const fromTitle = () => {
    if (touched || edit || !title.trim()) return;
    const r = parseCapture(title, { dateOrder: prefs?.dateOrder, weekStartsOn: prefs?.weekStartsOn });
    if (!r.when || r.ambiguities.length) return;
    setDate(format(r.when.start, "yyyy-MM-dd"));
    if (r.when.hasTime) setTime(format(r.when.start, "HH:mm"));
    if (r.recurrence) setRecurrence(r.recurrence);
    if (r.title) setTitle(r.title);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const remindAt = fromInputs(date, time);
    if (!remindAt) return;
    if (edit) {
      await act.mutateAsync({ id: edit.id, action: "reschedule", remindAt });
      toast.success("Reminder moved", { description: format(new Date(remindAt), "EEE d MMM, H:mm") });
    } else {
      await create.mutateAsync({ title, remindAt, category, recurrence: recurrence || null, notes: notes || null });
      toast.success("Reminder set", { description: `${title}, ${format(new Date(remindAt), "EEE d MMM, H:mm")}` });
    }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={edit ? "Change reminder time" : "New reminder"} description={edit ? edit.title : "Tip: write “Pay rent on the 1st every month” and the date fills itself in."}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          {!edit ? (
            <Field label="Remind me to">
              {(p) => <Input {...p} required autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onBlur={fromTitle} placeholder="Renew car insurance" />}
            </Field>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Day">{(p) => <Input {...p} type="date" required value={date} onChange={(e) => { setDate(e.target.value); setTouched(true); }} />}</Field>
            <Field label="Time">{(p) => <Input {...p} type="time" required value={time} onChange={(e) => { setTime(e.target.value); setTouched(true); }} />}</Field>
          </div>
          {!edit ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Kind">
                  {(p) => (
                    <Select {...p} value={category} onChange={(e) => setCategory(e.target.value as ReminderCategory)}>
                      {REMINDER_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                    </Select>
                  )}
                </Field>
                <Field label="Repeats">
                  {(p) => (
                    <Select {...p} value={recurrence} onChange={(e) => setRecurrence(e.target.value)}>
                      {RECURRENCE_PRESETS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                      {recurrence && !RECURRENCE_PRESETS.some((r) => r.value === recurrence) ? <option value={recurrence}>{describeRule(recurrence)}</option> : null}
                    </Select>
                  )}
                </Field>
              </div>
              <Field label="Notes">{(p) => <Textarea {...p} className="min-h-16" value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
            </>
          ) : null}
          <div className="mt-1 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={create.isPending || act.isPending}>{edit ? "Move reminder" : "Set reminder"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

