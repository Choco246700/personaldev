import { dayLabel } from "@lifepilot/core/capture";
import { addDays, format, isSameDay, startOfDay } from "date-fns";

export const toDateInput = (iso: string | null | undefined) => (iso ? format(new Date(iso), "yyyy-MM-dd") : "");
export const toTimeInput = (iso: string | null | undefined) => (iso ? format(new Date(iso), "HH:mm") : "");

/** Combine local date ("yyyy-MM-dd") and optional time ("HH:mm") into an ISO instant. */
export function fromInputs(date: string, time?: string | null): string | null {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time ? time.split(":").map(Number) : [0, 0];
  return new Date(y!, m! - 1, d!, hh ?? 0, mm ?? 0).toISOString();
}

export const timeLabel = (d: Date) => format(d, d.getMinutes() === 0 ? "h a" : "h:mm a").toLowerCase();

export function dueLabel(iso: string, hasTime: boolean, now = new Date()) {
  const d = new Date(iso);
  const day = dayLabel(d, now);
  return hasTime ? `${day}, ${timeLabel(d)}` : day;
}

export type DueTone = "overdue" | "today" | "soon" | "later";
export function dueTone(iso: string, hasTime: boolean, now = new Date()): DueTone {
  const d = new Date(iso);
  if (hasTime ? d < now : startOfDay(d) < startOfDay(now)) return "overdue";
  if (isSameDay(d, now)) return "today";
  if (d < addDays(startOfDay(now), 3)) return "soon";
  return "later";
}

export const greeting = (now: Date) => {
  const h = now.getHours();
  if (h < 5) return "Still up";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  if (h < 22) return "Good evening";
  return "Good night";
};
