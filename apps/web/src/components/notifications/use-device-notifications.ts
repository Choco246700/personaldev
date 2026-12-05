"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { currentSubscription, type PushState, pushState, turnOffPush, turnOnPush } from "@/lib/push";
import { keys, usePushSetup, useUpdatePreferences } from "@/lib/queries";

/**
 * Notifications on this device: reminders that pop up even when LifePilot is
 * closed. Shared by Settings and the Reminders page.
 *
 * `state` is null until the browser has been asked (it can't be known while
 * rendering on the server). `configured` is false where the server has no
 * push keys; then only the older "while LifePilot is open" notifications work.
 */
export function useDeviceNotifications() {
  const qc = useQueryClient();
  const { data: setup } = usePushSetup();
  const savePrefs = useUpdatePreferences();
  const [state, setState] = useState<PushState | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setState(await pushState());
    setEndpoint((await currentSubscription())?.endpoint ?? null);
  }, []);

  useEffect(() => {
    void refresh();
    // Permission can change in the browser's settings while the page is open.
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const turnOn = useCallback(async () => {
    if (!setup?.publicKey) return false;
    setBusy(true);
    const result = await turnOnPush(setup.publicKey);
    setBusy(false);
    await refresh();
    qc.invalidateQueries({ queryKey: keys.push });
    if (result === "denied") {
      toast.error("Notifications weren’t allowed.", { description: "Allow them for LifePilot in your browser’s site settings, or on a phone under Settings → Notifications, then try again." });
      return false;
    }
    if (result === "failed") {
      toast.error("Couldn’t turn on notifications here. Try again.");
      return false;
    }
    // Also show them while LifePilot is open (the reminder poller checks this).
    savePrefs.mutate({ browserNotifications: true });
    toast.success("Reminders will pop up on this device");
    return true;
  }, [setup?.publicKey, refresh, qc, savePrefs]);

  const turnOff = useCallback(async () => {
    setBusy(true);
    await turnOffPush();
    setBusy(false);
    await refresh();
    qc.invalidateQueries({ queryKey: keys.push });
  }, [refresh, qc]);

  const sendTest = useCallback(async () => {
    const sub = await currentSubscription();
    if (!sub) return;
    try {
      await api("/push/test", { body: { endpoint: sub.endpoint } });
      toast("Test sent", { description: "It should pop up in a few seconds." });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Couldn’t send a test.");
      await refresh();
    }
  }, [refresh]);

  return {
    configured: Boolean(setup?.publicKey),
    loaded: setup !== undefined && state !== null,
    state,
    busy,
    /** The account's other devices that get notifications. */
    others: setup?.devices.filter((d) => d.endpoint !== endpoint) ?? [],
    turnOn,
    turnOff,
    sendTest,
    refresh,
  };
}
