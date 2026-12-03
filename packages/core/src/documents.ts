/**
 * Document helpers shared by the web app and, later, the phone app: what kind
 * of file this really is, a readable title, and when to remind about a date
 * found inside it.
 */
import type { DocumentMime, FindingKind } from "./schemas";
import { fromWallClock, wallClock } from "./time";

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/**
 * The file's real type, read from its first bytes rather than its name or the
 * browser's claim. Returns null for anything LifePilot doesn't accept.
 */
export function sniffDocumentType(bytes: Uint8Array, fileName = ""): DocumentMime | null {
  if (startsWith(bytes, ascii("%PDF-"))) return "application/pdf";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
  if (/\.(txt|md|text)$/i.test(fileName) && isText(bytes)) return "text/plain";
  return null;
}

function isText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, 64 * 1024);
  if (sample.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(sample.length < bytes.length ? trimPartial(sample) : sample);
    return true;
  } catch {
    return false;
  }
}

/** Drop a UTF-8 sequence cut off at the end of a sample. */
function trimPartial(b: Uint8Array): Uint8Array {
  let end = b.length;
  for (let i = 1; i <= 3 && end - i >= 0; i++) {
    const c = b[end - i]!;
    if ((c & 0xc0) === 0x80) continue; // continuation byte
    if (c >= 0xc0) end -= i; // lead byte of an incomplete sequence
    break;
  }
  return b.subarray(0, end);
}

/** "scan_passport-2024 (1).pdf" → "Scan passport 2024" */
export function titleFromFileName(name: string): string {
  const base = name
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .replace(/\s*\(\d+\)$/, "")
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base || /^(img|image|scan|document|doc|file|dsc|pxl)?\s*\d*$/i.test(base)) return "Untitled document";
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** Whole days from today (in `tz`) to a YYYY-MM-DD date. Negative once it has passed. */
export function daysUntil(date: string, now: Date, tz: string): number {
  const w = wallClock(now, tz);
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(w.year, w.month - 1, w.day)) / 86_400_000);
}

/** The moment to remind: `daysBefore` days ahead of `date`, at `hhmm` local time. */
export function reminderTimeFor(date: string, daysBefore: number, tz: string, hhmm = "09:00"): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hour, minute] = hhmm.split(":").map(Number) as [number, number];
  return fromWallClock({ year: y, month: m, day: d - daysBefore, hour, minute }, tz);
}

const VERB: Record<FindingKind, string> = {
  expiry: "expires",
  renewal: "renews or ends",
  due: "is due",
  issue: "was issued",
  start: "starts",
  date: "has a date",
};

/** "Passport expires in 30 days", "Lease renews or ends tomorrow", "Insurance expires today" */
export function reminderTitleFor(docTitle: string, kind: FindingKind, daysBefore: number): string {
  const when = daysBefore === 0 ? "today" : daysBefore === 1 ? "tomorrow" : daysBefore % 7 === 0 && daysBefore <= 28 ? `in ${daysBefore / 7} week${daysBefore === 7 ? "" : "s"}` : `in ${daysBefore} days`;
  return `${docTitle} ${VERB[kind]} ${when}`;
}

/** Lead times offered for a date in a document. Longer for things that take a while to renew. */
export const LEAD_TIMES: Record<FindingKind, number[]> = {
  expiry: [90, 30, 7],
  renewal: [60, 30, 7],
  due: [7, 1],
  issue: [],
  start: [7, 1],
  date: [7, 1],
};
