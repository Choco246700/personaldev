"use client";

import { useEffect } from "react";

/**
 * Registers public/sw.js, which shows push notifications and stands in an
 * offline page when there's no connection. Rendered once, in the root layout.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((e) => console.warn("[sw] not registered", e));
  }, []);
  return null;
}
