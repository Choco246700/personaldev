"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { notifyHere, showNotification } from "@/lib/push";
import { keys, usePreferences, usePushSetup } from "@/lib/queries";
import { playSound, unlockSoundOnFirstTouch } from "@/lib/sounds";
import type { ReminderDTO } from "@/lib/types";

function inQuietHours(start?: string | null, end?: string | null, now = new Date()) {
  if (!start || !end) return false;
  const m = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const s = sh! * 60 + sm!;
  const e = eh! * 60 + em!;
  return s <= e ? m >= s && m < e : m >= s || m < e;
}

/**
 * Delivers reminders while LifePilot is open in any tab: every 30 seconds (and whenever
 * the tab becomes visible) it asks the server to fire what's due, then shows
 * an in-app notice, plays the chosen sound (not in quiet hours) and, if
 * allowed, a system notification.
 *
 * Reminders nobody saw here are fired by the server a couple of minutes later
 * and pushed to the devices that turned notifications on
 * (server/services/reminder-mail.ts).
 */
export function ReminderPoller() {
  const qc = useQueryClient();
  const { data: prefs } = usePreferences();
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const { data: push } = usePushSetup();
  const pushConfigured = useRef<boolean | undefined>(undefined);
  pushConfigured.current = push ? Boolean(push.publicKey) : undefined;

  useEffect(() => {
    let stopped = false;
    let busy = false;

    const act = async (id: string, body: Record<string, unknown>) => {
      await api(`/reminders/${id}`, { body });
      qc.invalidateQueries({ queryKey: keys.reminders });
    };

    // `quietSound`: our own sound already played, so the system notification needn't make another.
    const deliver = (r: ReminderDTO, quietSound: boolean) => {
      toast(r.title, {
        id: `reminder-${r.id}`,
        description: "Reminder",
        duration: Infinity,
        action: { label: "Done", onClick: () => act(r.id, { action: "done" }) },
        cancel: { label: "Snooze 10 min", onClick: () => act(r.id, { action: "snooze", minutes: 10 }) },
      });
      const p = prefsRef.current;
      if (!p || inQuietHours(p.quietStart, p.quietEnd)) return;
      void notifyHere(p.browserNotifications, pushConfigured.current)
        .then((yes) =>
          yes
            ? showNotification(r.title, { body: r.notes ?? "Reminder", tag: `reminder-${r.id}`, silent: quietSound, data: { url: "/reminders", reminderId: r.id } })
            : undefined,
        )
        .catch(() => {});
    };

    const poll = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const { fired } = await api<{ fired: ReminderDTO[] }>("/reminders/due", { method: "POST" });
        if (fired.length) {
          // One sound for the whole batch, however many came due at once.
          const p = prefsRef.current;
          const heard = !inQuietHours(p?.quietStart, p?.quietEnd) && (await playSound(p?.reminderSound ?? "chime"));
          fired.forEach((r) => deliver(r, heard));
          qc.invalidateQueries({ queryKey: keys.reminders });
        }
      } catch {
        // Offline or signed out: try again on the next tick.
      } finally {
        busy = false;
      }
    };

    const unlock = unlockSoundOnFirstTouch();
    poll();
    const id = window.setInterval(poll, 30_000);
    const onVisible = () => document.visibilityState === "visible" && poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
  }, [qc]);

  return null;
}
