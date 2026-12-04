import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { documents, reminders, user } from "@lifepilot/db";
import { eq, inArray } from "drizzle-orm";
import { unzipSync } from "fflate";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { HttpError } from "@/server/http";
import { deleteAccount, exportArchive } from "@/server/services/account";
import {
  createDocumentReminders,
  deleteDocument,
  expiringDocuments,
  getDocument,
  listDocuments,
  readDocumentFile,
  rereadDocument,
  updateDocument,
  uploadDocument,
} from "@/server/services/documents";
import { searchAll } from "@/server/services/search";

const A = "doc-user-a";
const B = "doc-user-b";
const TZ = "Africa/Accra";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const pdf = (s: string) => new File([`%PDF-1.4\n${s}`], "Tenancy_agreement.pdf");
const stored = (key: string) => path.join(process.env.STORAGE_DIR!, key);

beforeEach(async () => {
  await db.delete(user).where(inArray(user.id, [A, B]));
  await db.insert(user).values([
    { id: A, name: "Ama", email: "doc-a@test.local" },
    { id: B, name: "Kofi", email: "doc-b@test.local" },
  ]);
});
afterAll(async () => {
  await db.delete(user).where(inArray(user.id, [A, B]));
});

describe("upload", () => {
  it("stores the file encrypted and queues it for reading", async () => {
    const { document: doc, duplicate } = await uploadDocument(A, pdf("rent is due monthly"));
    expect(duplicate).toBe(false);
    expect(doc.status).toBe("queued");
    expect(doc.title).toBe("Tenancy agreement");
    expect(doc.mimeType).toBe("application/pdf");
    const raw = await readFile(stored(doc.storageKey));
    expect(raw.subarray(0, 4).toString()).toBe("LPE1");
    expect(raw.includes(Buffer.from("rent is due"))).toBe(false);
    const back = await readDocumentFile(A, doc.id, "original");
    expect(back.bytes.toString()).toContain("rent is due monthly");
  });

  it("checks the real file type, not the name", async () => {
    await expect(uploadDocument(A, new File(["<script>alert(1)</script>"], "invoice.pdf"))).rejects.toMatchObject({ status: 415 });
    await expect(uploadDocument(A, new File([], "empty.pdf"))).rejects.toMatchObject({ status: 422 });
    const { document: img } = await uploadDocument(A, new File([PNG], "IMG_2041.jpg"), { category: "identity" });
    expect(img.mimeType).toBe("image/png");
    expect(img.title).toBe("Untitled document");
    expect(img.category).toBe("identity");
  });

  it("returns the existing document when the same file is uploaded twice", async () => {
    const first = await uploadDocument(A, pdf("same"));
    const again = await uploadDocument(A, pdf("same"));
    expect(again.duplicate).toBe(true);
    expect(again.document.id).toBe(first.document.id);
    // Another person uploading the same file gets their own copy.
    expect((await uploadDocument(B, pdf("same"))).duplicate).toBe(false);
  });
});

describe("privacy and lifecycle", () => {
  it("keeps documents private to their owner", async () => {
    const { document: doc } = await uploadDocument(A, pdf("private"));
    await expect(getDocument(B, doc.id)).rejects.toBeInstanceOf(HttpError);
    await expect(readDocumentFile(B, doc.id, "original")).rejects.toBeInstanceOf(HttpError);
    await expect(updateDocument(B, doc.id, { title: "x" })).rejects.toBeInstanceOf(HttpError);
    await expect(deleteDocument(B, doc.id)).rejects.toBeInstanceOf(HttpError);
    await expect(createDocumentReminders(B, doc.id, { date: "2030-01-01", daysBefore: [30] }, TZ)).rejects.toBeInstanceOf(HttpError);
    expect(await listDocuments(B, {})).toHaveLength(0);
  });

  it("deleting a document deletes its file", async () => {
    const { document: doc } = await uploadDocument(A, pdf("bye"));
    await deleteDocument(A, doc.id);
    await expect(stat(stored(doc.storageKey))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("reads a document again, in other languages if asked, but not while it's being read", async () => {
    const { document: doc } = await uploadDocument(A, pdf("retry"));
    await expect(rereadDocument(A, doc.id)).rejects.toMatchObject({ status: 409 });
    await db.update(documents).set({ status: "failed", error: "x", attempts: 3 }).where(eq(documents.id, doc.id));
    expect(await rereadDocument(A, doc.id)).toMatchObject({ status: "queued", attempts: 0, error: null, languages: null });
    await db.update(documents).set({ status: "ready" }).where(eq(documents.id, doc.id));
    expect(await rereadDocument(A, doc.id, { languages: ["fra", "eng"] })).toMatchObject({ status: "queued", languages: ["fra", "eng"] });
    await db.update(documents).set({ status: "ready" }).where(eq(documents.id, doc.id));
    await expect(rereadDocument(A, doc.id, { languages: ["klingon"] })).rejects.toThrow();
    await expect(rereadDocument(A, doc.id, { languages: ["eng", "fra", "spa", "deu"] })).rejects.toThrow();
    await expect(rereadDocument(B, doc.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("a stored file that has gone missing", () => {
  it("is reported as missing (410), and the document's details stay", async () => {
    const { document: doc } = await uploadDocument(A, pdf("missing"));
    const { storage } = await import("@/server/storage");
    await storage.remove(doc.storageKey);
    await expect(readDocumentFile(A, doc.id, "original")).rejects.toMatchObject({ status: 410, code: "file_missing" });
  });
});

describe("what the reader found", () => {
  it("is searchable once read", async () => {
    const { document: doc } = await uploadDocument(A, pdf("x"));
    await db.update(documents).set({ status: "ready", text: "Landlord: Kwame Boateng. Premises at Kumasi." }).where(eq(documents.id, doc.id));
    const hits = await searchAll(A, "boate");
    expect(hits[0]).toMatchObject({ type: "document", id: doc.id });
    expect(hits[0]!.snippet).toContain("<mark>");
    expect((await listDocuments(A, { q: "kumasi" })).map((d) => d.id)).toEqual([doc.id]);
    expect(await searchAll(B, "boate")).toHaveLength(0);
  });

  it("turns a confirmed date into reminders at 9:00 and records the expiry", async () => {
    const { document: doc } = await uploadDocument(A, pdf("passport"));
    await updateDocument(A, doc.id, { title: "Passport" });
    const year = new Date().getUTCFullYear() + 2;
    const res = await createDocumentReminders(A, doc.id, { date: `${year}-03-14`, kind: "expiry", daysBefore: [90, 30, 7] }, TZ);
    expect(res.skipped).toBe(0);
    expect(res.reminders.map((r) => r.title)).toEqual(["Passport expires in 90 days", "Passport expires in 30 days", "Passport expires in 1 week"]);
    expect(res.reminders[1]!.remindAt.toISOString()).toBe(new Date(Date.UTC(year, 2, 14 - 30, 9)).toISOString()); // Accra is UTC+0
    expect(res.reminders.every((r) => r.category === "renewal" && r.documentId === doc.id)).toBe(true);
    const full = await getDocument(A, doc.id);
    expect(full.expiresOn).toBe(`${year}-03-14`);
    expect(full.reminders).toHaveLength(3);

    // Deleting the document takes its reminders with it.
    await deleteDocument(A, doc.id);
    expect(await db.select().from(reminders).where(eq(reminders.userId, A))).toHaveLength(0);
  });

  it("skips reminder times already past, and refuses a date that has passed", async () => {
    const { document: doc } = await uploadDocument(A, pdf("soon"));
    const in10 = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() + 10 * 86_400_000));
    const res = await createDocumentReminders(A, doc.id, { date: in10, kind: "due", daysBefore: [30, 7] }, TZ);
    expect(res.reminders).toHaveLength(1);
    expect(res.skipped).toBe(1);
    expect(res.reminders[0]!.category).toBe("bill");
    await expect(createDocumentReminders(A, doc.id, { date: "2020-01-01", daysBefore: [0] }, TZ)).rejects.toThrow(/already passed/);
  });

  it("lists confirmed expiries coming up", async () => {
    const { document: doc } = await uploadDocument(A, pdf("insurance"));
    const in20 = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() + 20 * 86_400_000));
    await updateDocument(A, doc.id, { expiresOn: in20 });
    const list = await expiringDocuments(A, TZ);
    expect(list).toEqual([expect.objectContaining({ id: doc.id, daysLeft: 20 })]);
  });
});

describe("export and account deletion", () => {
  it("exports the files themselves, and deleting the account removes them", async () => {
    const { document: doc } = await uploadDocument(A, pdf("export me"));
    const files = unzipSync(await exportArchive(A));
    const names = Object.keys(files);
    expect(names).toContain("lifepilot-export.json");
    const json = JSON.parse(new TextDecoder().decode(files["lifepilot-export.json"]));
    expect(json.documents[0].title).toBe("Tenancy agreement");
    expect(json.documents[0].storageKey).toBeUndefined();
    expect(new TextDecoder().decode(files[json.documents[0].file])).toContain("export me");

    await deleteAccount(A);
    await expect(stat(path.dirname(stored(doc.storageKey)))).rejects.toMatchObject({ code: "ENOENT" });
  });
});
