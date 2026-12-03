import { describe, expect, it } from "vitest";
import { daysUntil, reminderTimeFor, reminderTitleFor, sniffDocumentType, titleFromFileName } from "../src/documents";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("sniffDocumentType", () => {
  it("reads the real type from the first bytes", () => {
    expect(sniffDocumentType(bytes("%PDF-1.7\n"), "x.jpg")).toBe("application/pdf");
    expect(sniffDocumentType(bytes([0xff, 0xd8, 0xff, 0xe0]), "x.pdf")).toBe("image/jpeg");
    expect(sniffDocumentType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffDocumentType(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 "))).toBe("image/webp");
  });

  it("accepts text only when named as text and valid UTF-8", () => {
    const t = new TextEncoder().encode("Lease ends 31 March 2027. Rent ₵2,000.");
    expect(sniffDocumentType(t, "lease.txt")).toBe("text/plain");
    expect(sniffDocumentType(t, "lease.exe")).toBeNull();
    expect(sniffDocumentType(bytes("MZ", [0, 0, 1]), "evil.txt")).toBeNull();
    expect(sniffDocumentType(bytes("<html><script>"), "page.html")).toBeNull();
  });
});

describe("titleFromFileName", () => {
  it("makes a readable title", () => {
    expect(titleFromFileName("scan_passport-2024 (1).pdf")).toBe("Scan passport 2024");
    expect(titleFromFileName("ECG tenancy.agreement.PDF")).toBe("ECG tenancy agreement");
    expect(titleFromFileName("IMG_2041.jpg")).toBe("Untitled document");
  });
});

describe("reminder dates", () => {
  it("counts days in the user's zone", () => {
    const now = new Date("2026-12-03T23:30:00Z"); // still 3 Dec in Accra, already 4 Dec in Tokyo
    expect(daysUntil("2026-12-10", now, "Africa/Accra")).toBe(7);
    expect(daysUntil("2026-12-10", now, "Asia/Tokyo")).toBe(6);
    expect(daysUntil("2026-12-01", now, "Africa/Accra")).toBe(-2);
  });

  it("reminds at 9:00 local time, across month boundaries", () => {
    expect(reminderTimeFor("2027-03-12", 30, "Africa/Accra").toISOString()).toBe("2027-02-10T09:00:00.000Z");
    expect(reminderTimeFor("2027-03-12", 0, "Europe/London").toISOString()).toBe("2027-03-12T09:00:00.000Z");
    expect(reminderTimeFor("2027-07-01", 0, "Europe/London").toISOString()).toBe("2027-07-01T08:00:00.000Z");
  });

  it("writes plain titles", () => {
    expect(reminderTitleFor("Passport", "expiry", 90)).toBe("Passport expires in 90 days");
    expect(reminderTitleFor("Passport", "expiry", 7)).toBe("Passport expires in 1 week");
    expect(reminderTitleFor("Lease", "renewal", 1)).toBe("Lease renews or ends tomorrow");
    expect(reminderTitleFor("Water bill", "due", 0)).toBe("Water bill is due today");
  });
});
