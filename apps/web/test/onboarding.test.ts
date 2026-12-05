import { documents, habits, passkey, tasks, user } from "@lifepilot/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeCard } from "@/lib/tour-position";
import { db } from "@/server/db";
import { gettingStarted } from "@/server/services/getting-started";

describe("where the tour's card goes", () => {
  const view = { width: 1440, height: 900 };
  const card = { width: 360, height: 200 };

  it("sits below a target near the top, centred on it", () => {
    const p = placeCard({ top: 20, left: 600, width: 200, height: 40 }, card, view);
    expect(p).toEqual({ top: 74, left: 520, side: "below" });
  });

  it("goes above when there's no room below", () => {
    const p = placeCard({ top: 820, left: 600, width: 200, height: 60 }, card, view);
    expect(p.side).toBe("above");
    expect(p.top).toBe(820 - 14 - 200);
  });

  it("takes the side asked for first, such as right of the sidebar", () => {
    const p = placeCard({ top: 100, left: 12, width: 232, height: 400 }, card, view, { prefer: ["right"] });
    expect(p).toMatchObject({ side: "right", left: 12 + 232 + 14 });
  });

  it("never leaves the screen", () => {
    const p = placeCard({ top: 10, left: 1400, width: 30, height: 30 }, card, view);
    expect(p.left + card.width).toBeLessThanOrEqual(view.width - 12);
    expect(p.left).toBeGreaterThanOrEqual(12);
  });

  it("centres the card when there's nothing to point at", () => {
    expect(placeCard(null, card, view)).toEqual({ top: 350, left: 540, side: "center" });
  });

  it("docks along the bottom when no side has room, away from the target", () => {
    const phone = { width: 390, height: 844 };
    const p = placeCard({ top: 0, left: 0, width: 390, height: 700 }, { width: 366, height: 240 }, phone);
    expect(p).toMatchObject({ side: "dock", top: 844 - 240 - 12 });
  });
});

describe("getting started", () => {
  const who = "onboarding-user";
  beforeAll(async () => {
    await db.delete(user).where(eq(user.id, who));
    await db.insert(user).values({ id: who, name: "New", email: "new-onboarding@lifepilot.app" });
  });
  afterAll(() => db.delete(user).where(eq(user.id, who)));

  it("starts with nothing done", async () => {
    expect(await gettingStarted(who)).toEqual({ task: false, checklist: false, document: false, passkey: false, email: false });
  });

  it("ticks each step off from what the person has done", async () => {
    await db.insert(tasks).values({ userId: who, title: "Call the bank" });
    await db.insert(habits).values({ userId: who, title: "Make the bed", schedule: { kind: "daily" }, startDay: "2026-12-05" });
    await db.insert(documents).values({ userId: who, title: "Lease", fileName: "lease.pdf", mimeType: "application/pdf", sizeBytes: 1, sha256: "s", storageKey: `${who}/a` });
    await db.insert(passkey).values({ id: `${who}-pk`, userId: who, publicKey: "k", credentialID: "c", counter: 0, deviceType: "singleDevice", backedUp: false });
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, who));
    expect(await gettingStarted(who)).toEqual({ task: true, checklist: true, document: true, passkey: true, email: true });
  });
});
