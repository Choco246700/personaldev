/*
 * LifePilot's service worker: shows reminders pushed while LifePilot is
 * closed, lets them be done or snoozed from the notification, and shows a
 * friendly page instead of the browser's error when there's no connection.
 * Nothing else is cached: LifePilot always loads fresh from the server.
 *
 * Registered by src/components/shell/service-worker.tsx. Change VERSION when
 * the offline page or icons change, so devices fetch them again.
 */

const VERSION = "1";
const CACHE = `lifepilot-offline-${VERSION}`;
const OFFLINE = "/offline.html";
const ICON = "/icons/icon-192.png";
const BADGE = "/icons/badge-96.png";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll([OFFLINE, ICON, BADGE]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith("lifepilot-") && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Pages only: when one can't load, the offline page stands in. Everything else goes straight to the network.
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE).then((r) => r || Response.error())));
});

self.addEventListener("push", (event) => {
  let m = {};
  try {
    m = event.data ? event.data.json() : {};
  } catch {
    m = { body: event.data ? event.data.text() : "" };
  }
  const options = {
    body: m.body || "You have a reminder.",
    tag: m.tag || "lifepilot",
    renotify: Boolean(m.tag),
    icon: ICON,
    badge: BADGE,
    timestamp: Date.now(),
    data: { url: m.url || "/reminders", reminderId: m.reminderId || null },
    // Shown where the system supports them (Android, Windows, ChromeOS); iPhone shows the notification alone.
    actions: m.reminderId
      ? [
          { action: "done", title: "Done" },
          { action: "snooze", title: "Snooze 10 min" },
        ]
      : [],
  };
  event.waitUntil(self.registration.showNotification(m.title || "LifePilot", options));
});

async function act(id, body) {
  const res = await fetch(`/api/v1/reminders/${encodeURIComponent(id)}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "x-timezone": Intl.DateTimeFormat().resolvedOptions().timeZone },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(String(res.status));
}

async function open(url) {
  const target = new URL(url, self.location.origin);
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const same = windows.find((w) => new URL(w.url).origin === target.origin);
  if (same) {
    await same.focus();
    if (same.url !== target.href && "navigate" in same) await same.navigate(target.href).catch(() => {});
    return;
  }
  await self.clients.openWindow(target.href);
}

self.addEventListener("notificationclick", (event) => {
  const { url, reminderId } = event.notification.data || {};
  event.notification.close();
  const body = event.action === "done" ? { action: "done" } : event.action === "snooze" ? { action: "snooze", minutes: 10 } : null;
  event.waitUntil(
    // Done and Snooze happen without opening anything; if that fails (signed out, offline), the app opens instead.
    body && reminderId ? act(reminderId, body).catch(() => open(url || "/reminders")) : open(url || "/reminders"),
  );
});
