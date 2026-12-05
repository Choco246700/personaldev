"use client";

import type { Preferences } from "@lifepilot/core/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { Smartphone, X } from "lucide-react";
import { toast } from "sonner";
import { useDeviceNotifications } from "@/components/notifications/use-device-notifications";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { keys, useUpdatePreferences } from "@/lib/queries";
import { useMounted } from "@/lib/use-mounted";
import { Row } from "./settings-ui";

const HINTS = {
  on: "Reminders pop up here, even when LifePilot is closed.",
  off: "Get reminders here as notifications, even when LifePilot is closed.",
  denied: "Blocked for LifePilot. Allow notifications in your browser’s site settings (on a phone: Settings → Notifications), then come back.",
  "needs-install": "On iPhone and iPad, add LifePilot to your Home Screen first: tap Share, then “Add to Home Screen”. Open it from there and turn this on.",
  unsupported: "This browser can’t show notifications. Try Chrome, Edge, Firefox or Safari.",
} as const;

/** Settings → Notifications: reminders as notifications on the device in hand. */
export function DeviceNotificationsRow({ prefs }: { prefs: Preferences }) {
  const n = useDeviceNotifications();
  if (n.loaded && !n.configured) return <BrowserNotificationsRow prefs={prefs} />;
  const state = n.state ?? "off";
  return (
    <div>
      <Row label="Notifications on this device" hint={HINTS[state]}>
        {state === "on" ? (
          <Button size="sm" variant="ghost" onClick={() => void n.sendTest()}>
            Send a test
          </Button>
        ) : null}
        {state === "on" || state === "off" ? (
          <Switch
            label="Notifications on this device"
            checked={state === "on"}
            disabled={!n.loaded || n.busy}
            onCheckedChange={(v) => void (v ? n.turnOn() : n.turnOff())}
          />
        ) : null}
      </Row>
      <OtherDevices devices={n.others} />
    </div>
  );
}

function OtherDevices({ devices }: { devices: { id: string; device: string | null }[] }) {
  const qc = useQueryClient();
  if (!devices.length) return null;
  return (
    <div className="pb-3">
      <p className="text-[13px] text-fg-faint">Also getting notifications:</p>
      <ul className="mt-1 flex flex-wrap gap-2">
        {devices.map((d) => (
          <li key={d.id} className="flex items-center gap-1.5 rounded-full bg-well py-1 pr-1 pl-3 text-[13px]">
            <Smartphone className="size-3.5 text-fg-faint" aria-hidden />
            {d.device ?? "Another device"}
            <button
              type="button"
              aria-label={`Stop notifications to ${d.device ?? "that device"}`}
              title="Stop notifications there"
              className="grid size-6 place-items-center rounded-full text-fg-faint transition-colors hover:bg-pane hover:text-fg"
              onClick={async () => {
                await api(`/push/devices/${d.id}`, { method: "DELETE" }).catch(() => toast.error("Couldn’t remove it. Try again."));
                qc.invalidateQueries({ queryKey: keys.push });
              }}
            >
              <X className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Where the server can't send push: notifications only while LifePilot is open in a tab. */
function BrowserNotificationsRow({ prefs }: { prefs: Preferences }) {
  const update = useUpdatePreferences();
  const mounted = useMounted();
  const permission = mounted && typeof Notification !== "undefined" ? Notification.permission : "default";
  return (
    <Row label="Browser notifications" hint={permission === "denied" ? "Blocked in your browser's site settings" : "While LifePilot is open in another tab."}>
      <Switch
        label="Browser notifications"
        checked={prefs.browserNotifications && permission === "granted"}
        onCheckedChange={async (v) => {
          if (v && permission !== "granted") {
            const p = await Notification.requestPermission();
            if (p !== "granted") return toast.error("Your browser didn't allow notifications.");
          }
          update.mutate({ browserNotifications: v });
        }}
      />
    </Row>
  );
}
