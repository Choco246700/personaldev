import "server-only";
import { areas, auditLog, events, notes, preferences, reminders, tasks, user } from "@lifepilot/db";
import { eq } from "drizzle-orm";
import { zipSync } from "fflate";
import { db } from "../db";
import { storage } from "../storage";
import { documentsForExport } from "./documents";
import { goalsForExport } from "./goals";
import { habitsForExport } from "./habits";
import { householdForExport, leaveBeforeDeletion, type ItemsOnLeaving } from "./household";
import { moneyForExport } from "./money";

export async function audit(userId: string | null, action: string, meta: { ipAddress: string | null; userAgent: string | null }, detail?: unknown) {
  await db.insert(auditLog).values({ userId, action, detail: detail ?? null, ...meta });
}

/** Everything LifePilot stores about the user, in a portable JSON document. */
export async function exportAccount(userId: string) {
  const strip = <T extends { search?: unknown }>(rows: T[]) => rows.map(({ search: _s, ...r }) => r);
  const [u, prefs, a, t, e, r, n, d, log, g, h, money, household] = await Promise.all([
    db.select({ id: user.id, name: user.name, email: user.email, createdAt: user.createdAt }).from(user).where(eq(user.id, userId)),
    db.select().from(preferences).where(eq(preferences.userId, userId)),
    db.select().from(areas).where(eq(areas.userId, userId)),
    db.select().from(tasks).where(eq(tasks.userId, userId)),
    db.select().from(events).where(eq(events.userId, userId)),
    db.select().from(reminders).where(eq(reminders.userId, userId)),
    db.select().from(notes).where(eq(notes.userId, userId)),
    documentsForExport(userId),
    db.select().from(auditLog).where(eq(auditLog.userId, userId)),
    goalsForExport(userId),
    habitsForExport(userId),
    moneyForExport(userId),
    householdForExport(userId),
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
    goals: g,
    habits: h,
    money,
    household,
    documents: d.map(({ search: _s, storageKey: _k, thumbKey: _t, lockedAt: _l, attempts: _a, ...doc }, i) => ({ ...doc, file: archivePath(i, doc.fileName) })),
    auditLog: log,
  };
}

const archivePath = (i: number, name: string) => `documents/${String(i + 1).padStart(3, "0")}-${name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120)}`;

/**
 * The export as a zip: everything in `lifepilot-export.json`, plus each
 * document's original file, decrypted, under `documents/`.
 */
export async function exportArchive(userId: string): Promise<Uint8Array> {
  const data = await exportAccount(userId);
  const rows = await documentsForExport(userId);
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
    "lifepilot-export.json": new TextEncoder().encode(JSON.stringify(data, null, 2)),
  };
  for (const [i, doc] of rows.entries()) {
    try {
      // Stored files are already compressed or small; skip recompressing them.
      files[archivePath(i, doc.fileName)] = [await storage.get(doc.storageKey), { level: 0 }];
    } catch (e) {
      console.error("[export] couldn't read a stored document", doc.id, e);
    }
  }
  return zipSync(files, { level: 6 });
}

/**
 * Permanently deletes the user: every owned row cascades, then their stored
 * files go. In a household, what they added to shared areas is deleted with
 * them ("take"), or stays with the household ("leave"), as they choose.
 */
export async function deleteAccount(userId: string, householdItems: ItemsOnLeaving = "take") {
  await leaveBeforeDeletion(userId, householdItems);
  await db.delete(user).where(eq(user.id, userId));
  await storage.removeUser(userId);
}
