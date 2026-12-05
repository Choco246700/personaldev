import { pushSubscriptions, user } from "@lifepilot/db";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { updatePreferences } from "@/server/services/preferences";
import { deviceName, isPushService, listDevices, pushSubscriptionInput, removeDevice, sendPush, subscribe, unsubscribe } from "@/server/services/push";
import { fireAndSendDueReminders } from "@/server/services/reminder-mail";
import { createReminder } from "@/server/services/reminders";

// The push services themselves are stood in for: each "device" records what it was sent, or answers with a status.
const push = vi.hoisted(() => ({ sent: [] as { endpoint: string; message: Record<string, unknown> }[], status: {} as Record<string, number> }));
vi.mock("web-push", () => {
  class WebPushError extends Error {
    constructor(
      message: string,
      public statusCode: number,
      public headers: Record<string, string>,
      public body: string,
      public endpoint: string,
    ) {
      super(message);
    }
  }
  return {
    WebPushError,
    sendNotification: async (sub: { endpoint: string }, payload: string) => {
      const status = push.status[sub.endpoint];
      if (status) throw new WebPushError("Received unexpected response code", status, {}, "", sub.endpoint);
      push.sent.push({ endpoint: sub.endpoint, message: JSON.parse(payload) });
      return { statusCode: 201, body: "", headers: {} };
    },
  };
});

const A = "push-a";
const B = "push-b";
const PHONE = "https://fcm.googleapis.com/fcm/send/phone-of-a";
const LAPTOP = "https://updates.push.services.mozilla.com/wpush/v2/laptop-of-a";
const keys = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const to = (endpoint: string) => push.sent.filter((s) => s.endpoint === endpoint).map((s) => s.message);

beforeEach(async () => {
  vi.stubEnv("VAPID_PUBLIC_KEY", "test-public-key");
  vi.stubEnv("VAPID_PRIVATE_KEY", "test-private-key");
  push.sent.length = 0;
  push.status = {};
  await db.delete(user).where(inArray(user.id, [A, B]));
  await db.insert(user).values([
    { id: A, name: "Ama", email: "ama@push.test", emailVerified: false },
    { id: B, name: "Kofi", email: "kofi@push.test", emailVerified: false },
  ]);
  for (const id of [A, B]) await updatePreferences(id, { timezone: "Africa/Accra", quietStart: null, quietEnd: null });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await db.delete(user).where(inArray(user.id, [A, B]));
});

describe("which push addresses are accepted", () => {
  it("takes the browsers' push services", () => {
    for (const ok of [
      PHONE,
      LAPTOP,
      "https://web.push.apple.com/QGuQyavXutnMxe",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ])
      expect(isPushService(ok), ok).toBe(true);
  });

  it("refuses anything else, so an account can't make the server call other places", () => {
    for (const bad of [
      "http://fcm.googleapis.com/fcm/send/x",
      "https://fcm.googleapis.com.evil.test/x",
      "https://evilfcm.googleapis.com.test/x",
      "https://fcm.googleapis.com:8443/x",
      "https://localhost/x",
      "https://169.254.169.254/latest",
      "not a url",
    ])
      expect(isPushService(bad), bad).toBe(false);
    expect(pushSubscriptionInput.safeParse({ endpoint: "https://example.com/hook", keys }).success).toBe(false);
    expect(pushSubscriptionInput.safeParse({ endpoint: PHONE, keys }).success).toBe(true);
  });

  it("names devices from the browser", () => {
    expect(deviceName("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe("iPhone");
    expect(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0")).toBe("Edge on Windows");
    expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:132.0) Gecko/20100101 Firefox/132.0")).toBe("Firefox on Mac");
    expect(deviceName(null)).toBeNull();
  });
});

describe("devices", () => {
  it("remembers each device once, and hands it over to whoever turns notifications on there next", async () => {
    await subscribe(A, { endpoint: PHONE, keys }, "Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile");
    await subscribe(A, { endpoint: PHONE, keys }, "Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile");
    expect(await listDevices(A)).toMatchObject([{ device: "Chrome on Android", endpoint: PHONE }]);

    await subscribe(B, { endpoint: PHONE, keys }, null);
    expect(await listDevices(A)).toHaveLength(0);
    expect(await listDevices(B)).toHaveLength(1);
  });

  it("only lets the owner turn a device off", async () => {
    await subscribe(A, { endpoint: PHONE, keys }, null);
    await unsubscribe(B, PHONE);
    const [d] = await listDevices(A);
    await removeDevice(B, d!.id);
    await removeDevice(A, "not-an-id");
    expect(await listDevices(A)).toHaveLength(1);
    await unsubscribe(A, PHONE);
    expect(await listDevices(A)).toHaveLength(0);
  });
});

describe("sending", () => {
  it("reaches every device of the account, and forgets ones whose address has gone", async () => {
    await subscribe(A, { endpoint: PHONE, keys }, null);
    await subscribe(A, { endpoint: LAPTOP, keys }, null);
    push.status[LAPTOP] = 410;
    const r = await sendPush(A, { title: "Hello", body: "There", tag: "t", url: "/today" });
    expect(r).toEqual({ sent: 1, removed: 1 });
    expect(to(PHONE)).toEqual([{ title: "Hello", body: "There", tag: "t", url: "/today" }]);
    const left = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, A));
    expect(left.map((s) => s.endpoint)).toEqual([PHONE]);
    expect(left[0]!.lastSuccessAt).not.toBeNull();
  });

  it("keeps a device through a passing failure", async () => {
    await subscribe(A, { endpoint: PHONE, keys }, null);
    push.status[PHONE] = 503;
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    expect(await sendPush(A, { title: "Hi", body: "", tag: "t", url: "/" })).toEqual({ sent: 0, removed: 0 });
    expect(await listDevices(A)).toHaveLength(1);
  });

  it("does nothing where push isn't set up", async () => {
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    await subscribe(A, { endpoint: PHONE, keys }, null);
    expect(await sendPush(A, { title: "Hi", body: "", tag: "t", url: "/" })).toEqual({ sent: 0, removed: 0 });
    expect(push.sent).toHaveLength(0);
  });
});

describe("reminders nobody saw", () => {
  it("pop up on the account's devices, with Done and Snooze", async () => {
    await subscribe(A, { endpoint: PHONE, keys }, null);
    const r = await createReminder(A, { title: "Call mum", remindAt: ago(5) });
    const res = await fireAndSendDueReminders();
    expect(res.pushed).toBeGreaterThanOrEqual(1);
    expect(to(PHONE)).toEqual([{ title: "Call mum", body: "Reminder", tag: `reminder-${r.id}`, url: "/reminders", reminderId: r.id }]);
  });

  it("wait while an open tab may still show them", async () => {
    await subscribe(A, { endpoint: PHONE, keys }, null);
    await createReminder(A, { title: "Just due", remindAt: ago(0.5) });
    await fireAndSendDueReminders();
    expect(to(PHONE)).toHaveLength(0);
  });

  it("come as one notification when many are due at once", async () => {
    await subscribe(A, { endpoint: PHONE, keys }, null);
    for (const t of ["One", "Two", "Three", "Four"]) await createReminder(A, { title: t, remindAt: ago(5) });
    await fireAndSendDueReminders();
    expect(to(PHONE)).toEqual([{ title: "4 reminders", body: "One · Two · Three · Four", tag: "reminders", url: "/reminders" }]);
  });

  it("stay quiet in quiet hours", async () => {
    await subscribe(A, { endpoint: PHONE, keys }, null);
    const hhmm = (d: Date) => d.toISOString().slice(11, 16);
    await updatePreferences(A, { quietStart: hhmm(new Date(Date.now() - 60 * 60_000)), quietEnd: hhmm(new Date(Date.now() + 60 * 60_000)) });
    await createReminder(A, { title: "Late thought", remindAt: ago(5) });
    await fireAndSendDueReminders();
    expect(to(PHONE)).toHaveLength(0);
  });

  it("only go to the account they belong to", async () => {
    await subscribe(B, { endpoint: PHONE, keys }, null);
    await createReminder(A, { title: "Private", remindAt: ago(5) });
    await fireAndSendDueReminders();
    expect(to(PHONE)).toHaveLength(0);
  });
});
