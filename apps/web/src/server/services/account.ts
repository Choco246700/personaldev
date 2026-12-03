import "server-only";
import { areas, auditLog, events, notes, preferences, reminders, tasks, user } from "@lifepilot/db";
import { eq } from "drizzle-orm";
import { db } from "../db";

export async function audit(userId: string | null, action: string, meta: { ipAddress: string | null; userAgent: string | null }, detail?: unknown) {
  await db.insert(auditLog).values({ userId, action, detail: detail ?? null, ...meta });
}

/** Everything LifePilot stores about the user, in a portable JSON document. */
export async function exportAccount(userId: string) {
  const strip = <T extends { search?: unknown }>(rows: T[]) => rows.map(({ search: _s, ...r }) => r);
  const [u, prefs, a, t, e, r, n, log] = await Promise.all([
    db.select({ id: user.id, name: user.name, email: user.email, createdAt: user.createdAt }).from(user).where(eq(user.id, userId)),
    db.select().from(preferences).where(eq(preferences.userId, userId)),
    db.select().from(areas).where(eq(areas.userId, userId)),
    db.select().from(tasks).where(eq(tasks.userId, userId)),
    db.select().from(events).where(eq(events.userId, userId)),
    db.select().from(reminders).where(eq(reminders.userId, userId)),
    db.select().from(notes).where(eq(notes.userId, userId)),
    db.select().from(auditLog).where(eq(auditLog.userId, userId)),
  ]);
  return {
    format: "lifepilot-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    account: u[0] ?? null,
    preferences: prefs[0]?.data ?? null,
    areas: a,
    tasks: strip(t),
    events: e,
    reminders: r,
    notes: strip(n),
    auditLog: log,
  };
}

/** Permanently deletes the user. Every owned row cascades. */
export async function deleteAccount(userId: string) {
  await db.delete(user).where(eq(user.id, userId));
}
