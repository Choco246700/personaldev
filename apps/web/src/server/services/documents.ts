import "server-only";
import { maxDocumentBytes, maxDocumentLabel } from "@/lib/limits";
import { createHash, randomUUID } from "node:crypto";
import { daysUntil, reminderTimeFor, reminderTitleFor, sniffDocumentType, titleFromFileName } from "@lifepilot/core/documents";
import {
  DOCUMENT_CATEGORIES,
  documentPatch,
  documentQuery,
  documentReread,
  documentRemindersInput,
  type DocumentCategory,
} from "@lifepilot/core/schemas";
import { documents, householdMembers, reminders, workerStatus } from "@lifepilot/db";
import { and, asc, desc, eq, getTableColumns, gte, ilike, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import { householdOf } from "../access";
import { db } from "../db";
import { HttpError, notFound } from "../http";
import { MissingFileError, storage } from "../storage";

const { text: _text, search: _search, ...listColumns } = getTableColumns(documents);
export type DocumentRow = typeof documents.$inferSelect;
export type DocumentSummary = Omit<DocumentRow, "text" | "search">;

/**
 * Documents the user can open: their own, and those other members shared
 * with their household (read-only: every change below is the owner's).
 */
export const readableBy = (userId: string) =>
  or(
    eq(documents.userId, userId),
    inArray(documents.householdId, db.select({ id: householdMembers.householdId }).from(householdMembers).where(eq(householdMembers.userId, userId))),
  )!;

/** Wake the document worker. It also polls, so a missed notification only delays. */
const notifyWorker = (id: string) => db.execute(sql`select pg_notify('document_jobs', ${id})`);

export async function listDocuments(userId: string, raw: unknown): Promise<DocumentSummary[]> {
  const q = documentQuery.parse(raw);
  const conds = [readableBy(userId)];
  if (q.category) conds.push(eq(documents.category, q.category));
  if (q.q) {
    const words = q.q.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
    const like = `%${q.q.replace(/[%_\\]/g, "\\$&")}%`;
    const prefix = words.length ? sql`${documents.search} @@ to_tsquery('simple', ${words.map((w) => `${w}:*`).join(" & ")})` : sql`false`;
    conds.push(or(prefix, ilike(documents.title, like), ilike(documents.fileName, like))!);
  }
  return db.select(listColumns).from(documents).where(and(...conds)).orderBy(desc(documents.createdAt)).limit(500);
}

export async function getDocument(userId: string, id: string) {
  const [doc] = await db.select().from(documents).where(and(eq(documents.id, id), readableBy(userId)));
  if (!doc) throw notFound("That document");
  // Reminders are private: only the caller's own show.
  const linked = await db
    .select({ id: reminders.id, title: reminders.title, remindAt: reminders.remindAt, status: reminders.status })
    .from(reminders)
    .where(and(eq(reminders.documentId, id), eq(reminders.userId, userId)))
    .orderBy(asc(reminders.remindAt));
  const { search: _s, ...rest } = doc;
  return { ...rest, reminders: linked };
}

/**
 * Stores an uploaded file and queues it for reading. A file the user already
 * uploaded comes back as the existing document instead of a copy.
 */
export async function uploadDocument(userId: string, file: File, opts: { category?: string | null; title?: string | null } = {}) {
  if (file.size === 0) throw new HttpError(422, "empty_file", "That file is empty.");
  if (file.size > maxDocumentBytes) {
    throw new HttpError(413, "too_large", `Files can be up to ${maxDocumentLabel}. This one is ${(file.size / 1024 / 1024).toFixed(1)} MB.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = sniffDocumentType(bytes, file.name);
  if (!mimeType) {
    throw new HttpError(415, "unsupported_type", "LifePilot can store PDFs, photos and scans (JPEG, PNG or WebP) and plain text files. This file isn't one of those.");
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const [existing] = await db
    .select(listColumns)
    .from(documents)
    .where(and(eq(documents.userId, userId), eq(documents.sha256, sha256)));
  if (existing) return { document: existing, duplicate: true };

  const category: DocumentCategory = DOCUMENT_CATEGORIES.includes(opts.category as DocumentCategory) ? (opts.category as DocumentCategory) : "other";
  const title = opts.title?.trim().slice(0, 200) || titleFromFileName(file.name);
  const id = randomUUID();
  const storageKey = `${userId}/${id.replace(/-/g, "")}`;

  await storage.put(storageKey, bytes);
  try {
    const [doc] = await db
      .insert(documents)
      .values({
        id,
        userId,
        title,
        category,
        fileName: file.name.slice(0, 255) || "document",
        mimeType,
        sizeBytes: bytes.length,
        sha256,
        storageKey,
      })
      .returning(listColumns);
    await notifyWorker(id);
    return { document: doc!, duplicate: false };
  } catch (e) {
    await storage.remove(storageKey);
    // Two uploads of the same file at once: the other one won.
    if ((e as { code?: string }).code === "23505") {
      const [dup] = await db.select(listColumns).from(documents).where(and(eq(documents.userId, userId), eq(documents.sha256, sha256)));
      if (dup) return { document: dup, duplicate: true };
    }
    throw e;
  }
}

/** Edits the owner's document; `shared` shares it read-only with their household, or stops sharing it. */
export async function updateDocument(userId: string, id: string, raw: unknown) {
  const { shared, ...patch } = documentPatch.parse(raw);
  const values: Partial<typeof documents.$inferInsert> = { ...patch };
  if (shared === true) {
    const m = await householdOf(userId);
    if (!m) throw new HttpError(409, "no_household", "Start or join a household first, under Settings.");
    values.householdId = m.householdId;
  } else if (shared === false) values.householdId = null;
  await assertOwnDocument(userId, id);
  const [doc] = await db
    .update(documents)
    .set(values)
    .where(and(eq(documents.id, id), eq(documents.userId, userId)))
    .returning(listColumns);
  if (!doc) throw notFound("That document");
  return doc;
}

/** 404 when the user can't see the document at all, 403 when it's one shared with them. */
async function assertOwnDocument(userId: string, id: string) {
  const [doc] = await db.select({ userId: documents.userId }).from(documents).where(and(eq(documents.id, id), readableBy(userId)));
  if (!doc) throw notFound("That document");
  if (doc.userId !== userId) throw new HttpError(403, "read_only", "This document was shared with you to read. Only the person who shared it can change it.");
}

export async function deleteDocument(userId: string, id: string) {
  await assertOwnDocument(userId, id);
  const [doc] = await db
    .delete(documents)
    .where(and(eq(documents.id, id), eq(documents.userId, userId)))
    .returning({ storageKey: documents.storageKey, thumbKey: documents.thumbKey });
  if (!doc) throw notFound("That document");
  await storage.remove(doc.storageKey, doc.thumbKey);
}

export async function readDocumentFile(userId: string, id: string, which: "original" | "thumb") {
  const [doc] = await db
    .select({ storageKey: documents.storageKey, thumbKey: documents.thumbKey, mimeType: documents.mimeType, fileName: documents.fileName })
    .from(documents)
    .where(and(eq(documents.id, id), readableBy(userId)));
  if (!doc) throw notFound("That document");
  if (which === "thumb" && !doc.thumbKey) throw notFound("A preview for that document");
  try {
    if (which === "thumb") return { bytes: await storage.get(doc.thumbKey!), mimeType: "image/webp", fileName: `${doc.fileName}.webp` };
    return { bytes: await storage.get(doc.storageKey), mimeType: doc.mimeType, fileName: doc.fileName };
  } catch (e) {
    // The row exists but the file doesn't: usually storage was switched without copying files across (pnpm storage:copy).
    if (e instanceof MissingFileError) throw new HttpError(410, "file_missing", "This document's file is missing from storage. Its details and the text read from it are still here.");
    throw e;
  }
}

/**
 * Reads a document again: one that couldn't be read, or one that was, in
 * other languages (say a French lease first read as English). Without
 * languages it's read in the account's document languages.
 */
export async function rereadDocument(userId: string, id: string, raw: unknown = {}) {
  const { languages } = documentReread.parse(raw ?? {});
  await assertOwnDocument(userId, id);
  const [doc] = await db
    .update(documents)
    .set({ status: "queued", attempts: 0, error: null, lockedAt: null, languages: languages ?? null })
    .where(and(eq(documents.id, id), eq(documents.userId, userId), or(eq(documents.status, "failed"), eq(documents.status, "ready"))))
    .returning(listColumns);
  if (!doc) {
    const [exists] = await db.select({ id: documents.id }).from(documents).where(and(eq(documents.id, id), eq(documents.userId, userId)));
    if (!exists) throw notFound("That document");
    throw new HttpError(409, "busy", "This document is being read right now. Try again once it's done.");
  }
  await notifyWorker(id);
  return doc;
}

/** OCR languages installed where the worker runs; null if no worker has reported yet. */
export async function installedOcrLanguages(): Promise<{ installed: string[] | null; reportedAt: Date | null }> {
  const [row] = await db.select().from(workerStatus).where(eq(workerStatus.key, "ocr_languages"));
  return { installed: Array.isArray(row?.value) ? (row.value as string[]) : null, reportedAt: row?.updatedAt ?? null };
}

/**
 * Creates reminders ahead of a date the user picked from the document, at
 * 9:00 their time. Choosing an expiry or renewal date also records it as the
 * document's expiry, since the user has just confirmed it.
 */
export async function createDocumentReminders(userId: string, id: string, raw: unknown, tz: string) {
  const input = documentRemindersInput.parse(raw);
  await assertOwnDocument(userId, id);
  const [doc] = await db.select(listColumns).from(documents).where(and(eq(documents.id, id), eq(documents.userId, userId)));
  if (!doc) throw notFound("That document");

  const now = new Date();
  const leads = [...new Set(input.daysBefore)].sort((a, b) => b - a);
  const rows = leads
    .map((daysBefore) => ({ daysBefore, remindAt: reminderTimeFor(input.date, daysBefore, tz) }))
    .filter((r) => r.remindAt > now);
  if (!rows.length) {
    throw new HttpError(422, "in_the_past", daysUntil(input.date, now, tz) < 0 ? "That date has already passed." : "Those reminder times have already passed.");
  }

  const category = input.kind === "due" ? "bill" : input.kind === "expiry" || input.kind === "renewal" ? "renewal" : "deadline";
  return db.transaction(async (tx) => {
    const created = await tx
      .insert(reminders)
      .values(
        rows.map((r) => ({
          userId,
          documentId: id,
          title: reminderTitleFor(doc.title, input.kind, r.daysBefore),
          notes: `From your document “${doc.title}”.`,
          remindAt: r.remindAt,
          category: category as "bill" | "renewal" | "deadline",
        })),
      )
      .returning();
    if ((input.kind === "expiry" || input.kind === "renewal") && !doc.expiresOn) {
      await tx.update(documents).set({ expiresOn: input.date }).where(eq(documents.id, id));
    }
    return { reminders: created, skipped: leads.length - rows.length };
  });
}

/** Documents with a confirmed expiry from 30 days ago to `withinDays` ahead, soonest first, shared ones included. */
export async function expiringDocuments(userId: string, tz: string, withinDays = 120) {
  const today = new Date();
  const fmt = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  const from = fmt(new Date(today.getTime() - 30 * 86_400_000));
  const to = fmt(new Date(today.getTime() + withinDays * 86_400_000));
  const rows = await db
    .select({ id: documents.id, title: documents.title, category: documents.category, expiresOn: documents.expiresOn })
    .from(documents)
    .where(and(readableBy(userId), isNotNull(documents.expiresOn), gte(documents.expiresOn, from), lte(documents.expiresOn, to)))
    .orderBy(asc(documents.expiresOn))
    .limit(20);
  return rows.map((r) => ({ ...r, expiresOn: r.expiresOn!, daysLeft: daysUntil(r.expiresOn!, today, tz) }));
}

/** Every document row a user has, for export. */
export async function documentsForExport(userId: string) {
  return db.select().from(documents).where(eq(documents.userId, userId)).orderBy(asc(documents.createdAt));
}

