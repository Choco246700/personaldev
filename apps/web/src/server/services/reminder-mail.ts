import "server-only";
import { quietUntil } from "@lifepilot/core/time";
import { documents, events, reminders, user } from "@lifepilot/db";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "../db";
import { appUrl, enqueueEmail } from "../email/outbox";
import { reminderEmail, type ReminderLine } from "../email/templates";
import { getPreferences } from "./preferences";
import { fireDueReminders, type ReminderRow } from "./reminders";

/**
 * How long a reminder waits for an open LifePilot tab to show it before the
 * server fires it and emails instead. Tabs check every 30 seconds.
 */
export const GRACE_MS = 2 * 60_000;
const BATCH_USERS = 200;

/**
 * Fires reminders that came due while nobody had LifePilot open, for every
 * user, and emails them to people who've confirmed their address and kept
 * email reminders on. Quiet hours hold the email until they end.
 */
export async function fireAndEmailDueReminders(now = new Date()) {
  const cutoff = new Date(now.getTime() - GRACE_MS);
  const owners = await db
    .selectDistinct({ userId: reminders.userId })
    .from(reminders)
    .where(and(eq(reminders.status, "pending"), lte(reminders.remindAt, cutoff)))
    .limit(BATCH_USERS);

  let fired = 0;
  let emailed = 0;
  for (const { userId } of owners) {
    const prefs = await getPreferences(userId);
    const due = await fireDueReminders(userId, prefs.timezone, now);
    fired += due.length;
    if (!due.length || !prefs.emailReminders) continue;

    const [u] = await db.select({ email: user.email, emailVerified: user.emailVerified }).from(user).where(eq(user.id, userId));
    if (!u?.emailVerified) continue;

    const items = await describe(due, prefs.timezone, now);
    await enqueueEmail({
      ...reminderEmail({ items, appUrl: appUrl(), settingsUrl: `${appUrl()}/settings#notifications` }),
      to: u.email,
      kind: "reminder",
      userId,
      notBefore: quietUntil(now, prefs.timezone, prefs.quietStart, prefs.quietEnd) ?? now,
    });
    emailed++;
  }
  return { users: owners.length, fired, emailed };
}

async function describe(due: ReminderRow[], tz: string, now: Date): Promise<ReminderLine[]> {
  const time = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(d);
  const day = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(d);

  const eventIds = due.map((r) => r.eventId).filter((x): x is string => Boolean(x));
  const docIds = due.map((r) => r.documentId).filter((x): x is string => Boolean(x));
  const [evs, docs] = await Promise.all([
    eventIds.length ? db.select({ id: events.id, title: events.title, startsAt: events.startsAt, location: events.location }).from(events).where(inArray(events.id, eventIds)) : [],
    docIds.length ? db.select({ id: documents.id, title: documents.title }).from(documents).where(inArray(documents.id, docIds)) : [],
  ]);

  return due
    .sort((a, b) => a.remindAt.getTime() - b.remindAt.getTime())
    .map((r) => {
      let detail: string | null = r.notes?.split("\n")[0]?.slice(0, 200) || null;
      const ev = r.eventId ? evs.find((e) => e.id === r.eventId) : null;
      if (ev && r.offsetMinutes != null) {
        const startsAt = new Date(r.remindAt.getTime() + r.offsetMinutes * 60_000);
        detail = `${ev.title} at ${time(startsAt)}${ev.location ? `, ${ev.location}` : ""}`;
      }
      const doc = r.documentId ? docs.find((d) => d.id === r.documentId) : null;
      if (doc) detail = `From your document “${doc.title}”.`;
      const lateMin = (now.getTime() - r.remindAt.getTime()) / 60_000;
      const late = lateMin > 30 ? `Was due ${day(r.remindAt) === day(now) ? "at" : `on ${day(r.remindAt)} at`} ${time(r.remindAt)}.` : null;
      return { title: r.title, detail, late };
    });
}

/** Removes sent emails' records after 30 days. */
export async function pruneOutbox() {
  await db.execute(sql`delete from email_outbox where status in ('sent', 'failed') and created_at < now() - interval '30 days'`);
}
