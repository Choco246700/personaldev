import "server-only";
import { emailOutbox, workerStatus } from "@lifepilot/db";
import { and, eq, lte, sql } from "drizzle-orm";
import { db } from "../db";

/** The worker writes a heartbeat every 30 seconds; two minutes without one means it has stopped. */
const STALE_MS = 2 * 60_000;

/**
 * Whether the background worker is running, and what it can do. Emails,
 * reminders while the app is closed and document reading all wait for it,
 * so the app says so instead of leaving people wondering where an email went.
 */
export async function workerHealth(userId: string) {
  const [[beat], [mine]] = await Promise.all([
    db.select().from(workerStatus).where(eq(workerStatus.key, "heartbeat")),
    db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(emailOutbox)
      .where(and(eq(emailOutbox.userId, userId), eq(emailOutbox.status, "queued"), lte(emailOutbox.notBefore, new Date()))),
  ]);
  const jobs = (beat?.value ?? {}) as { mail?: boolean; reminders?: boolean };
  return {
    running: Boolean(beat && Date.now() - beat.updatedAt.getTime() < STALE_MS),
    lastSeen: beat?.updatedAt ?? null,
    mail: jobs.mail ?? false,
    reminders: jobs.reminders ?? false,
    emailsWaiting: mine?.n ?? 0,
  };
}
