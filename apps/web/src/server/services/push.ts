import "server-only";
import { pushSubscriptions } from "@lifepilot/db";
import { and, eq, inArray } from "drizzle-orm";
import { sendNotification, WebPushError } from "web-push";
import { z } from "zod";
import { db } from "../db";
import { appUrl } from "../email/outbox";

/**
 * Push notifications: reminders that pop up on a phone or computer even when
 * LifePilot is closed. Each device that turns them on gives us an address at
 * its push service (Google's for Chrome and Android, Apple's for iPhone and
 * Safari, Mozilla's for Firefox, Microsoft's for Edge); we send an encrypted
 * message there and the device shows it (public/sw.js).
 *
 * Needs VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (see the README). Without
 * them push is simply off, and the rest of LifePilot doesn't change.
 */

export function pushKeys() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  return publicKey && privateKey ? { publicKey, privateKey } : null;
}

/** Who push services should contact about these messages: the app's own address, or a mailto: on local servers. */
function subject() {
  const set = process.env.VAPID_SUBJECT?.trim();
  if (set) return set;
  const url = appUrl();
  return url.startsWith("https://") ? url : "mailto:push@lifepilot.invalid";
}

/**
 * The push services browsers use. Only these get our messages, so an account
 * can't make the server send requests anywhere else.
 */
const PUSH_HOSTS = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];
export const isPushService = (endpoint: string) => {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && PUSH_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
};

export const pushSubscriptionInput = z.object({
  endpoint: z.string().max(2000).refine(isPushService, "That isn't a push service this browser could use."),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInput>;

/** A short name for a device, from its browser's user agent: "Chrome on Android". */
export function deviceName(ua: string | null | undefined) {
  if (!ua) return null;
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X|Macintosh/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /CrOS/.test(ua)
              ? "ChromeOS"
              : /Linux/.test(ua)
                ? "Linux"
                : null;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /SamsungBrowser/.test(ua)
      ? "Samsung Internet"
      : /OPR\//.test(ua)
        ? "Opera"
        : /Firefox|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome|CriOS/.test(ua)
            ? "Chrome"
            : /Safari/.test(ua)
              ? "Safari"
              : null;
  // On iPhone and iPad every browser is Safari underneath, and push works from the Home Screen app.
  if (os === "iPhone" || os === "iPad") return os;
  return [browser, os].filter(Boolean).join(" on ") || null;
}

/** Turns push on for this device, for this account (taking it over if someone else used it before). */
export async function subscribe(userId: string, input: PushSubscriptionInput, userAgent: string | null) {
  const values = { userId, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, device: deviceName(userAgent) };
  await db
    .insert(pushSubscriptions)
    .values(values)
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, p256dh: values.p256dh, auth: values.auth, device: values.device, createdAt: new Date() } });
}

export async function unsubscribe(userId: string, endpoint: string) {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export async function listDevices(userId: string) {
  return db
    .select({ id: pushSubscriptions.id, device: pushSubscriptions.device, endpoint: pushSubscriptions.endpoint, createdAt: pushSubscriptions.createdAt })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId))
    .orderBy(pushSubscriptions.createdAt);
}

export async function removeDevice(userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) return;
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.id, id)));
}

/** What the service worker shows. Kept small: push services take about 4 KB. */
export type PushMessage = {
  title: string;
  body: string;
  /** A later message with the same tag replaces this one instead of piling up. */
  tag: string;
  /** Opened when the notification is tapped. */
  url: string;
  /** Lets the notification offer Done and Snooze. */
  reminderId?: string;
};

/**
 * Sends a message to every device the account turned push on for. Devices
 * whose push address has gone (the app was uninstalled, or notifications were
 * switched off in the phone's settings) are forgotten.
 */
export async function sendPush(userId: string, message: PushMessage, only?: { endpoint: string }) {
  const keys = pushKeys();
  if (!keys) return { sent: 0, removed: 0 };
  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(only ? and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, only.endpoint)) : eq(pushSubscriptions.userId, userId));
  if (!subs.length) return { sent: 0, removed: 0 };

  const payload = JSON.stringify({ ...message, title: message.title.slice(0, 200), body: message.body.slice(0, 500) });
  const gone: string[] = [];
  const worked: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          vapidDetails: { subject: subject(), publicKey: keys.publicKey, privateKey: keys.privateKey },
          // A reminder that can't be delivered within a day isn't worth showing.
          TTL: 24 * 60 * 60,
          urgency: "high",
          timeout: 10_000,
        });
        worked.push(s.id);
      } catch (e) {
        if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) gone.push(s.id);
        else console.warn("[push] not delivered", e instanceof WebPushError ? `${e.statusCode} ${e.body}`.trim() : e);
      }
    }),
  );
  if (gone.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone));
  if (worked.length) await db.update(pushSubscriptions).set({ lastSuccessAt: new Date() }).where(inArray(pushSubscriptions.id, worked));
  return { sent: worked.length, removed: gone.length };
}
