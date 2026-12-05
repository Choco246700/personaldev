import "server-only";
import { emailOutbox } from "@lifepilot/db";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "../db";
import { sendSoon } from "./deliver";
import type { RenderedEmail } from "./templates";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type EmailKind = "password_reset" | "verify_email" | "account_exists" | "reminder" | "household_invite" | "test";

/**
 * Queues an email, wakes the Python worker if one runs, and has the app send
 * it once the response is out (see deliver.ts). Inside a
 * transaction the email is only queued if the transaction commits.
 */
export async function enqueueEmail(
  email: RenderedEmail & { to: string; kind: EmailKind; userId?: string | null; notBefore?: Date },
  tx: Tx | typeof db = db,
) {
  const [row] = await tx
    .insert(emailOutbox)
    .values({
      userId: email.userId ?? null,
      toAddress: email.to,
      kind: email.kind,
      subject: email.subject,
      textBody: email.text,
      htmlBody: email.html,
      notBefore: email.notBefore ?? new Date(),
    })
    .returning({ id: emailOutbox.id });
  // NOTIFY inside a transaction is delivered on commit. A running worker hears it; the app also sends it itself once the response is out.
  await tx.execute(sql`select pg_notify('email_jobs', ${row!.id})`);
  sendSoon();
  return row!.id;
}

/**
 * Whether an email of this kind was queued for this user in the last few
 * seconds. Used so a double click, or signing up and then signing in straight
 * away, doesn't send the same link twice.
 */
export async function queuedRecently(userId: string, kind: EmailKind, withinSeconds: number) {
  const since = new Date(Date.now() - withinSeconds * 1000);
  const [row] = await db
    .select({ id: emailOutbox.id })
    .from(emailOutbox)
    .where(and(eq(emailOutbox.userId, userId), eq(emailOutbox.kind, kind), gt(emailOutbox.createdAt, since)))
    .limit(1);
  return Boolean(row);
}

/** How many emails of this kind were queued for this user in the last while. */
export async function queuedCount(userId: string, kind: EmailKind, withinSeconds: number) {
  const since = new Date(Date.now() - withinSeconds * 1000);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(emailOutbox)
    .where(and(eq(emailOutbox.userId, userId), eq(emailOutbox.kind, kind), gt(emailOutbox.createdAt, since)));
  return row?.n ?? 0;
}

export const appUrl = () => (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
