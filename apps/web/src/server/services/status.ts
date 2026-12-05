import "server-only";
import { emailOutbox, workerStatus } from "@lifepilot/db";
import { and, eq, lte, sql } from "drizzle-orm";
import { db } from "../db";
import { smtpFromEnv } from "../email/deliver";

/** The worker writes a heartbeat every 30 seconds; two minutes without one means it has stopped. */
const STALE_MS = 2 * 60_000;
/** Scheduled jobs on hosting run every 5 minutes, and GitHub sometimes runs them late. */
const TICK_STALE_MS = 20 * 60_000;

/**
 * Whether email and reminders are being looked after, so the app can say so
 * instead of leaving people wondering where an email went. Email goes out
 * when the app can send it itself (SMTP settings on the web app) or the
 * background worker is running; reminders while the app is closed need the
 * regular tick from either.
 */
export async function workerHealth(userId: string) {
  const [[beat], [tick], [mine]] = await Promise.all([
    db.select().from(workerStatus).where(eq(workerStatus.key, "heartbeat")),
    db.select().from(workerStatus).where(eq(workerStatus.key, "tick")),
    db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(emailOutbox)
      .where(and(eq(emailOutbox.userId, userId), eq(emailOutbox.status, "queued"), lte(emailOutbox.notBefore, new Date()))),
  ]);
  const jobs = (beat?.value ?? {}) as { mail?: boolean; reminders?: boolean };
  const worker = Boolean(beat && Date.now() - beat.updatedAt.getTime() < STALE_MS);
  const appSends = smtpFromEnv() !== null;
  return {
    running: worker || appSends,
    worker,
    lastSeen: beat?.updatedAt ?? null,
    mail: appSends || (worker && (jobs.mail ?? false)),
    reminders: Boolean(tick && Date.now() - tick.updatedAt.getTime() < TICK_STALE_MS),
    emailsWaiting: mine?.n ?? 0,
  };
}
