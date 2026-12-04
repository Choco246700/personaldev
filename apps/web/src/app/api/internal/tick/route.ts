import { timingSafeEqual } from "node:crypto";
import { fireAndEmailDueReminders, pruneOutbox } from "@/server/services/reminder-mail";

/**
 * Called by the background worker about every 30 seconds: fires reminders
 * nobody saw in the app and queues their emails. Not for browsers; it needs
 * the shared WORKER_SECRET.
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
  if (Math.random() < 0.01) await pruneOutbox();
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
