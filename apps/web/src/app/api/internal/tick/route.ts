import { timingSafeEqual } from "node:crypto";
import { workerStatus } from "@lifepilot/db";
import { db } from "@/server/db";
import { deliverQueued } from "@/server/email/deliver";
import { fireAndEmailDueReminders, pruneOutbox } from "@/server/services/reminder-mail";

// Sending a batch of email can take a while on a slow mail server.
export const maxDuration = 60;

/**
 * The clock for everything that happens while nobody has LifePilot open:
 * fires reminders nobody saw in the app, queues their emails, and sends
 * whatever email is waiting (retries, and emails held for quiet hours).
 * Called every 30 seconds by the background worker where one runs, and by a
 * scheduled GitHub Actions job (.github/workflows/tick.yml) on hosting
 * without one. Not for browsers; it needs the shared WORKER_SECRET.
 */
export async function POST(req: Request) {
  const secret = process.env.WORKER_SECRET;
  if (!secret) return Response.json({ error: { code: "not_configured", message: "WORKER_SECRET isn't set." } }, { status: 503 });
  const given = Buffer.from(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "");
  const expected = Buffer.from(secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return Response.json({ error: { code: "unauthorized", message: "Wrong worker secret." } }, { status: 401 });
  }
  const result = await fireAndEmailDueReminders();
  const sent = await deliverQueued();
  // So the app can tell whether reminders are being looked after while it's closed.
  await db
    .insert(workerStatus)
    .values({ key: "tick", value: {} })
    .onConflictDoUpdate({ target: workerStatus.key, set: { updatedAt: new Date() } });
  if (Math.random() < 0.01) await pruneOutbox();
  return Response.json({ ...result, sent }, { headers: { "Cache-Control": "no-store" } });
}
