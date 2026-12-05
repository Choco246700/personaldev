"use client";

import { api } from "./api";

/**
 * This device's side of push notifications (the server's is
 * server/services/push.ts; the service worker is public/sw.js).
 */

export type PushState =
  /** The browser can't do push at all. */
  | "unsupported"
  /** An iPhone or iPad in the browser: push works once LifePilot is on the Home Screen. */
  | "needs-install"
  /** The person blocked notifications for LifePilot in the browser or phone settings. */
  | "denied"
  | "off"
  | "on";

export const isIOS = () =>
  typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export const isStandalone = () =>
  typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

const canPush = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export async function registration() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration("/")) ?? null;
}

export async function currentSubscription() {
  if (!canPush()) return null;
  return (await (await registration())?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (!canPush()) return isIOS() && !isStandalone() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  return Notification.permission === "granted" && (await currentSubscription()) ? "on" : "off";
}

function keyBytes(base64url: string) {
  const b64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/**
 * Asks for permission (the browser shows its own prompt, so call this from a
 * tap), subscribes, and tells the server. Returns what happened.
 */
export async function turnOnPush(publicKey: string): Promise<"on" | "denied" | "failed"> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return "denied";
  try {
    const reg = (await registration()) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }));
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    // A subscription made with another key (the server's keys changed) can't receive our messages.
    const key = sub?.options.applicationServerKey;
    if (sub && key && btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") !== publicKey) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    await api("/push", { body: sub.toJSON() });
    return "on";
  } catch (e) {
    console.warn("[push] couldn't turn on", e);
    return "failed";
  }
}

/** Stops push here, on the server and in the browser. */
export async function turnOffPush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await api("/push", { method: "DELETE", body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/**
 * Whether to show a system notification here while LifePilot is open. Where
 * push is set up that follows this device's switch in Settings; elsewhere (or
 * before that's known) the older account-wide setting.
 */
export async function notifyHere(browserNotifications: boolean, pushConfigured: boolean | undefined) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  return pushConfigured ? Boolean(await currentSubscription()) : browserNotifications;
}

/**
 * Shows a system notification while LifePilot is open. Through the service
 * worker where there is one: phones only allow notifications that way.
 */
export async function showNotification(title: string, options: NotificationOptions & { data?: unknown }) {
  const reg = await registration();
  if (reg) return reg.showNotification(title, { icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", ...options });
  const n = new Notification(title, { icon: "/icons/icon-192.png", ...options });
  n.onclick = () => {
    window.focus();
    n.close();
  };
}
