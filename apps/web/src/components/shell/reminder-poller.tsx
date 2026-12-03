"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { keys, usePreferences } from "@/lib/queries";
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
 * an in-app notice and, if allowed, a browser notification.
 *
 * Push notifications for when the app is closed need the background worker
 * planned for the mobile release; this component is honest about being the
 * in-app channel only.
 */
export function ReminderPoller() {
  const qc = useQueryClient();
  const { data: prefs } = usePreferences();
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    let stopped = false;
    let busy = false;

    const act = async (id: string, body: Record<string, unknown>) => {
      await api(`/reminders/${id}`, { body });
      qc.invalidateQueries({ queryKey: keys.reminders });
    };

    const deliver = (r: ReminderDTO) => {
      toast(r.title, {
        id: `reminder-${r.id}`,
        description: "Reminder",
        duration: Infinity,
        action: { label: "Done", onClick: () => act(r.id, { action: "done" }) },
        cancel: { label: "Snooze 10 min", onClick: () => act(r.id, { action: "snooze", minutes: 10 }) },
      });
      const p = prefsRef.current;
      if (
        p?.browserNotifications &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted" &&
        !inQuietHours(p.quietStart, p.quietEnd)
      ) {
        const n = new Notification(r.title, { body: r.notes ?? "LifePilot reminder", tag: r.id, icon: "/icon.svg" });
        n.onclick = () => {
          window.focus();
          n.close();
        };
      }
    };

    const poll = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const { fired } = await api<{ fired: ReminderDTO[] }>("/reminders/due", { method: "POST" });
        if (fired.length) {
          fired.forEach(deliver);
          qc.invalidateQueries({ queryKey: keys.reminders });
        }
      } catch {
        // Offline or signed out: try again on the next tick.
      } finally {
        busy = false;
      }
    };

    poll();
    const id = window.setInterval(poll, 30_000);
    const onVisible = () => document.visibilityState === "visible" && poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [qc]);

  return null;
}
