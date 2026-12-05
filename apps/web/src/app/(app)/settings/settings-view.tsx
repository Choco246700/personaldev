"use client";

import { COMMON_CURRENCIES } from "@lifepilot/core/money";
import { REMINDER_SOUNDS, type OcrLanguage, type Preferences, type ReminderSound, type SkyMode } from "@lifepilot/core/schemas";
import { skyAt } from "@lifepilot/core/sky";
import { coarsePlace } from "@lifepilot/core/sun";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Download, Fingerprint, Laptop, LogOut, Plus, Smartphone, Trash2, Users, Volume2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { LanguagePicker } from "@/components/documents/language-picker";
import { useUI } from "@/components/shell/ui-context";
import { useSky } from "@/components/sky/sky-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { Segmented, Switch } from "@/components/ui/misc";
import { api, ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";
import { signOutHere } from "@/lib/sign-out";
import { playSound, SOUND_LABELS } from "@/lib/sounds";
import { useMounted } from "@/lib/use-mounted";
import { useAreas, useDeleteArea, useHousehold, usePreferences, useSaveArea, useUpdatePreferences, useWorkerStatus } from "@/lib/queries";
import { CodeEntry } from "../../(auth)/check-email";
import { HouseholdSection, ItemsChoice } from "./household";
import { Row, Section } from "./settings-ui";

const SECTIONS = [
  ["profile", "Profile"],
  ["day", "Your day"],
  ["sky", "Sky"],
  ["notifications", "Notifications"],
  ["documents", "Documents"],
  ["money", "Money"],
  ["household", "Household"],
  ["areas", "Areas"],
  ["security", "Sign-in & security"],
  ["help", "Help"],
  ["data", "Your data"],
] as const;

type SettingsUser = { name: string; email: string; emailVerified: boolean };

const SECTION_IDS = SECTIONS.map(([id]) => id);

/**
 * Which section the reader is in: the last one whose heading has passed a
 * line a third of the way down the screen. At the very bottom the last few
 * sections can't scroll that far, so there the one picked from the menu
 * stays lit if it's on screen, and otherwise the last section does.
 */
function useActiveSection(ids: readonly string[]) {
  const [active, setActive] = useState<string>(ids[0]!);
  const chosen = useRef<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = window.innerHeight / 3;
      let current = ids[0]!;
      for (const id of ids) {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        if (top !== undefined && top <= line) current = id;
      }
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom) {
        const picked = chosen.current ? document.getElementById(chosen.current)?.getBoundingClientRect() : undefined;
        current = picked && picked.top >= 0 && picked.top < window.innerHeight ? chosen.current! : ids[ids.length - 1]!;
      }
      setActive(current);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Sections fill in as their data loads, which moves everything below them.
    const grow = new ResizeObserver(schedule);
    grow.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      grow.disconnect();
    };
  }, [ids]);
  const choose = (id: string) => {
    chosen.current = id;
    setActive(id);
  };
  return { active, choose };
}

export function SettingsView({ user }: { user: SettingsUser }) {
  const { data: prefs } = usePreferences();
  const { active, choose } = useActiveSection(SECTION_IDS);
  // Arriving from the link in a confirmation email.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("email") === "confirmed" && !q.get("error")) toast.success("Email confirmed. Reminders can reach you by email now.");
    else if (q.get("error")) toast.error("That confirmation link has expired or was already used. Send a new one under Notifications.");
    else return;
    window.history.replaceState(null, "", `${window.location.pathname}#notifications`);
    document.getElementById("notifications")?.scrollIntoView();
  }, []);
  return (
    <div className="mx-auto grid max-w-270 grid-cols-1 gap-3 lg:grid-cols-[220px_1fr]">
      <nav aria-label="Settings sections" className="hidden lg:block">
        <div className="veil sticky top-3 p-3">
          <p className="px-3 pt-2 pb-3 font-display text-2xl">Settings</p>
          {SECTIONS.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              onClick={() => choose(id)}
              aria-current={active === id ? "location" : undefined}
              className={cn(
                "relative block rounded-[10px] px-3 py-2 text-[14px] transition-colors",
                active === id ? "bg-well font-medium text-fg" : "text-fg-muted hover:bg-well hover:text-fg",
              )}
            >
              {active === id ? <span aria-hidden className="absolute top-2 bottom-2 left-0 w-0.75 rounded-full bg-accent" /> : null}
              {label}
            </a>
          ))}
        </div>
      </nav>
      <div className="veil px-5 py-6 sm:px-10 sm:py-9">
        <h1 className="font-display text-display lg:sr-only">Settings</h1>
        <Profile user={user} />
        {prefs ? (
          <>
            <Day prefs={prefs} />
            <SkySection />
            <Notifications prefs={prefs} user={user} />
            <DocumentsSection prefs={prefs} />
            <MoneySection prefs={prefs} />
          </>
        ) : (
          <div className="mt-10 h-64 animate-pulse rounded-2xl bg-well" />
        )}
        <HouseholdSection />
        <Areas />
        <Security />
        {prefs ? <HelpSection prefs={prefs} /> : null}
        <Data />
      </div>
    </div>
  );
}

function Profile({ user }: { user: { name: string; email: string } }) {
  const [name, setName] = useState(user.name);
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  return (
    <Section id="profile" title="Profile">
      <form
        className="grid max-w-xl grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          const { error } = await authClient.updateUser({ name: name.trim() });
          setSaving(false);
          if (error) toast.error("Couldn't update your name.");
          else {
            toast.success("Name updated");
            router.refresh();
          }
        }}
      >
        <Field label="Name">{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} required />}</Field>
        <Field label="Email" hint="Used to sign in">{(p) => <Input {...p} value={user.email} readOnly className="text-fg-muted" />}</Field>
        {name.trim() !== user.name ? (
          <div>
            <Button type="submit" variant="primary" size="sm" loading={saving}>Save name</Button>
          </div>
        ) : null}
      </form>
    </Section>
  );
}

function Day({ prefs }: { prefs: Preferences }) {
  const update = useUpdatePreferences();
  const zones = useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return [prefs.timezone];
    }
  }, [prefs.timezone]);
  const save = (patch: Partial<Preferences>) => update.mutate(patch, { onSuccess: () => toast.success("Saved", { id: "prefs" }) });
  return (
    <Section id="day" title="Your day" description="The planner uses these to suggest a realistic day. It only fills part of your free time, so there's room for breaks and surprises.">
      <div className="divide-y divide-line">
        <Row label="Day starts and ends" hint="The flight path on Today spans this window">
          <Input type="time" aria-label="Day starts" className="w-32" defaultValue={prefs.dayStart} onBlur={(e) => e.target.value !== prefs.dayStart && save({ dayStart: e.target.value })} />
          <span className="text-fg-faint">to</span>
          <Input type="time" aria-label="Day ends" className="w-32" defaultValue={prefs.dayEnd} onBlur={(e) => e.target.value !== prefs.dayEnd && save({ dayEnd: e.target.value })} />
        </Row>
        <Row label="Longest focus block" hint="Longer tasks are split into blocks of this size">
          <Select aria-label="Longest focus block" className="w-40" value={prefs.focusBlockMinutes} onChange={(e) => save({ focusBlockMinutes: Number(e.target.value) })}>
            {[25, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </Select>
        </Row>
        <Row label="Break after each block">
          <Select aria-label="Break after each block" className="w-40" value={prefs.breakMinutes} onChange={(e) => save({ breakMinutes: Number(e.target.value) })}>
            {[0, 5, 10, 15, 20, 30].map((m) => <option key={m} value={m}>{m === 0 ? "No break" : `${m} minutes`}</option>)}
          </Select>
        </Row>
        <Row label="How full to plan your day" hint={`Up to ${Math.round(prefs.planLoad * 100)}% of your free time. The rest stays open.`}>
          <input
            type="range"
            min={50}
            max={90}
            step={5}
            aria-label="Plan load"
            defaultValue={prefs.planLoad * 100}
            onPointerUp={(e) => save({ planLoad: Number((e.target as HTMLInputElement).value) / 100 })}
            onKeyUp={(e) => save({ planLoad: Number((e.target as HTMLInputElement).value) / 100 })}
            className="w-48 accent-(--accent)"
          />
        </Row>
        <Row label="Week starts on">
          <Segmented label="Week starts on" size="sm" value={String(prefs.weekStartsOn) as "0" | "1"} onChange={(v) => save({ weekStartsOn: Number(v) as 0 | 1 })} options={[{ value: "1", label: "Monday" }, { value: "0", label: "Sunday" }]} />
        </Row>
        <Row label="Dates like 03/04 mean" hint="Used when you type numeric dates">
          <Segmented label="Date order" size="sm" value={prefs.dateOrder} onChange={(v) => save({ dateOrder: v })} options={[{ value: "DMY", label: "3 April" }, { value: "MDY", label: "March 4" }]} />
        </Row>
        <Row label="Time zone">
          <Select aria-label="Time zone" className="w-64" value={prefs.timezone} onChange={(e) => save({ timezone: e.target.value })}>
            {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
          </Select>
        </Row>
      </div>
    </Section>
  );
}

function SkySection() {
  const { mode, setMode } = useSky();
  const update = useUpdatePreferences();
  const options: { value: SkyMode; label: string; hint: string; hour: number | null }[] = [
    { value: "live", label: "Follow the day", hint: "Dawn, daylight, dusk and night as they happen", hour: null },
    { value: "day", label: "Always day", hint: "A bright midday sky", hour: 11 },
    { value: "night", label: "Always night", hint: "Dark mode under the stars", hour: 22 },
  ];
  return (
    <Section id="sky" title="Sky" description="LifePilot's background is a sky. By default it follows your local time, so dark mode arrives with the evening.">
      <div role="radiogroup" aria-label="Sky" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {options.map((o) => {
          const s = o.hour === null ? null : skyAt(o.hour);
          const bg = s
            ? `linear-gradient(180deg, ${s.zenith}, ${s.mid} 60%, ${s.horizon})`
            : `linear-gradient(115deg, ${skyAt(6).horizon}, ${skyAt(12).mid} 35%, ${skyAt(18.2).horizon} 65%, ${skyAt(23).zenith})`;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={mode === o.value}
              onClick={() => {
                setMode(o.value);
                update.mutate({ skyMode: o.value });
              }}
              className={cn("overflow-hidden rounded-pane text-left transition-shadow", mode === o.value ? "shadow-[0_0_0_2px_var(--accent)]" : "shadow-[0_0_0_1px_var(--line-strong)] hover:shadow-[0_0_0_1px_var(--fg-faint)]")}
            >
              <span className="block h-24" style={{ background: bg }} />
              <span className="block px-4 py-3">
                <span className="block text-[15px] font-medium">{o.label}</span>
                <span className="block text-[13px] text-fg-muted">{o.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
      <SunRow />
    </Section>
  );
}

/** Where sunrise and sunset come from: the time zone (default) or the device's location. */
function SunRow() {
  const { sun, setPlace } = useSky();
  const { data: prefs } = usePreferences();
  const update = useUpdatePreferences();
  const [locating, setLocating] = useState(false);
  const mounted = useMounted();
  const zone = mounted ? Intl.DateTimeFormat().resolvedOptions().timeZone : "";
  const city = zone.split("/").pop()?.replace(/_/g, " ") ?? "";
  const saved = Boolean(prefs?.location);

  const today = !sun
    ? "Your time zone doesn’t name a place, so the sky uses a standard day (sunrise 6:00, sunset 18:15)."
    : sun.polar === "day"
      ? "The sun doesn’t set today where you are."
      : sun.polar === "night"
        ? "The sun doesn’t rise today where you are."
        : `Today: sunrise ${format(sun.sunrise!, "H:mm")}, sunset ${format(sun.sunset!, "H:mm")}.`;
  const source = saved ? "Worked out for your location, to within about a kilometre." : `Estimated from your time zone${city ? ` (${city})` : ""}, so it can be off by a few minutes.`;

  function locate() {
    if (!("geolocation" in navigator)) return toast.error("This browser can’t share its location.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const place = coarsePlace({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        update.mutate(
          { location: place },
          {
            onSuccess: () => {
              setPlace(place);
              toast.success("Sunrise and sunset now follow your location.");
            },
            onSettled: () => setLocating(false),
          },
        );
      },
      (err) => {
        setLocating(false);
        toast.error(
          err.code === err.PERMISSION_DENIED
            ? "Location access is blocked. Allow it for this site in your browser’s settings, or keep using your time zone."
            : "Couldn’t get your location. Try again in a moment.",
        );
      },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 60 * 60 * 1000 },
    );
  }

  function useZone() {
    update.mutate({ location: null }, { onSuccess: () => setPlace(null) });
  }

  return (
    <div className="mt-4 border-t border-line pt-1">
      <Row label="Sunrise and sunset" hint={mounted ? `${today} ${sun ? source : ""}` : undefined}>
        {saved ? (
          <Button size="sm" variant="ghost" onClick={useZone} loading={update.isPending && !locating}>
            Use my time zone instead
          </Button>
        ) : null}
        <Button size="sm" onClick={locate} loading={locating}>
          {saved ? "Update location" : "Use my location"}
        </Button>
      </Row>
      <p className="max-w-xl pb-2 text-[13px] text-pretty text-fg-faint">
        Your location is only used to work out the sun’s times. It’s rounded to about a kilometre before it’s saved, and you can remove it any time.
      </p>
    </div>
  );
}

/** Languages documents are read in (OCR). A single document can be read again in others from its panel. */
function DocumentsSection({ prefs }: { prefs: Preferences }) {
  const update = useUpdatePreferences();
  return (
    <Section
      id="documents"
      title="Documents"
      description="The languages your documents are usually written in. Scans and photos are read in these; a document in another language can be read again in its own from its panel."
    >
      <LanguagePicker label="Document languages" value={prefs.documentLanguages} onChange={(next) => update.mutate({ documentLanguages: next as OcrLanguage[] })} />
    </Section>
  );
}

/** Every currency the browser knows, common ones first, named in the reader's language. */
function currencyOptions() {
  const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("currency") ?? [...COMMON_CURRENCIES];
  const names = new Intl.DisplayNames(undefined, { type: "currency" });
  const label = (c: string) => `${names.of(c) ?? c} (${c})`;
  const common = COMMON_CURRENCIES.filter((c) => all.includes(c)).map((c) => ({ code: c, label: label(c) }));
  const rest = all.filter((c) => !(COMMON_CURRENCIES as readonly string[]).includes(c)).map((c) => ({ code: c, label: label(c) })).sort((a, b) => a.label.localeCompare(b.label));
  return { common, rest };
}

function MoneySection({ prefs }: { prefs: Preferences }) {
  const update = useUpdatePreferences();
  const { common, rest } = useMemo(currencyOptions, []);
  return (
    <Section id="money" title="Money" description="New spending, income, budgets and bills are written down in this currency. Changing it doesn't convert what you've already entered: those keep their own currency.">
      <Field label="Currency" className="max-w-sm">
        {(p) => (
          <Select {...p} value={prefs.currency ?? ""} onChange={(e) => update.mutate({ currency: e.target.value }, { onSuccess: () => toast.success("Currency saved") })}>
            {prefs.currency ? null : <option value="">Choose a currency</option>}
            <optgroup label="Common">
              {common.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="All currencies">
              {rest.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </optgroup>
          </Select>
        )}
      </Field>
    </Section>
  );
}

function Notifications({ prefs, user }: { prefs: Preferences; user: SettingsUser }) {
  const update = useUpdatePreferences();
  const mounted = useMounted();
  const permission = mounted && typeof Notification !== "undefined" ? Notification.permission : "default";
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const { data: worker } = useWorkerStatus();

  async function sendConfirmation() {
    setSending(true);
    const { error } = await authClient.sendVerificationEmail({ email: user.email, callbackURL: "/settings?email=confirmed" });
    setSending(false);
    if (error) return toast.error(error.status === 429 ? "A few links were sent already. Wait 15 minutes before asking again." : "Couldn't send the link. Try again.");
    setSent(true);
  }

  return (
    <Section id="notifications" title="Notifications" description="Reminders always appear inside LifePilot, with a sound if you like. Browser notifications reach you while it’s open in another tab; email reaches you when it isn’t. Phone push notifications arrive with the mobile app.">
      {worker && !worker.running ? (
        <p role="status" className="mb-2 rounded-[14px] bg-warn/15 px-4 py-3 text-[13.5px]">
          Email is delayed right now{worker.emailsWaiting ? `: ${worker.emailsWaiting === 1 ? "1 email is" : `${worker.emailsWaiting} emails are`} waiting to go out` : ""}. Nothing is lost; it goes out as soon as sending is back.
        </p>
      ) : null}
      <div className="divide-y divide-line">
        <div>
        <Row
          label="Email reminders"
          hint={
            user.emailVerified
              ? `Sent to ${user.email} when a reminder comes due and LifePilot isn’t open.`
              : sent
                ? `Sent to ${user.email}. Open the link in it, or enter its code below, to start getting reminders by email. Not in your inbox? Check Spam, or the Promotions tab in Gmail.`
                : `Confirm ${user.email} first, so reminders only go to an address that’s yours.`
          }
        >
          {user.emailVerified ? (
            <Switch label="Email reminders" checked={prefs.emailReminders} onCheckedChange={(v) => update.mutate({ emailReminders: v })} />
          ) : (
            <Button size="sm" onClick={sendConfirmation} loading={sending}>
              {sent ? "Send again" : "Send confirmation email"}
            </Button>
          )}
        </Row>
        {sent && !user.emailVerified ? (
          <CodeEntry email={user.email} onConfirmed={() => window.location.assign("/settings?email=confirmed#notifications")} className="max-w-sm pb-4" />
        ) : null}
        </div>
        <Row label="Reminder sound" hint={prefs.reminderSound === "none" ? "Reminders appear without a sound." : "Plays when a reminder comes due, except in quiet hours."}>
          <Select
            aria-label="Reminder sound"
            className="w-40"
            value={prefs.reminderSound}
            onChange={(e) => {
              const sound = e.target.value as ReminderSound;
              update.mutate({ reminderSound: sound });
              void playSound(sound);
            }}
          >
            {REMINDER_SOUNDS.map((s) => (
              <option key={s} value={s}>
                {SOUND_LABELS[s]}
              </option>
            ))}
          </Select>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Play the reminder sound"
            disabled={prefs.reminderSound === "none"}
            onClick={async () => {
              if (!(await playSound(prefs.reminderSound))) toast.error("Your browser didn’t play it. Check that this tab isn’t muted and your volume is up.", { description: "Browsers only let a page play sound after you’ve clicked or typed on it." });
            }}
          >
            <Volume2 className="size-4" />
            Play
          </Button>
        </Row>
        <Row label="Browser notifications" hint={permission === "denied" ? "Blocked in your browser's site settings" : undefined}>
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
        <Row label="Quiet hours" hint="No notifications, sounds or reminder emails in this window. Emails go out when it ends, and reminders wait for you in the app.">
          <Input type="time" aria-label="Quiet from" className="w-32" defaultValue={prefs.quietStart ?? ""} onBlur={(e) => update.mutate({ quietStart: e.target.value || null })} />
          <span className="text-fg-faint">to</span>
          <Input type="time" aria-label="Quiet until" className="w-32" defaultValue={prefs.quietEnd ?? ""} onBlur={(e) => update.mutate({ quietEnd: e.target.value || null })} />
        </Row>
      </div>
    </Section>
  );
}

const SWATCHES = ["#3D6BFF", "#7B5CFF", "#2FA37A", "#E0A33B", "#E5484D", "#0EA5B7", "#D946A8", "#64748B"];

function Areas() {
  const { data: areas } = useAreas();
  const { data: home } = useHousehold();
  const saveArea = useSaveArea();
  const del = useDeleteArea();
  const [draft, setDraft] = useState("");
  const mine = areas?.filter((a) => a.mine) ?? [];
  const fromOthers = areas?.filter((a) => !a.mine) ?? [];
  const household = home?.household;
  return (
    <Section
      id="areas"
      title="Areas"
      description={`The parts of your life you organise around. Give tasks and events an area to filter by it and colour them.${household ? ` Share an area and everyone in ${household.name} can see and edit what's in it.` : ""}`}
    >
      <ul className="flex flex-col gap-1">
        {mine.map((a) => (
          <li key={a.id} className="group flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[12px] px-2 py-1.5 hover:bg-well">
            <div className="flex gap-1">
              {SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Colour ${c}`}
                  aria-pressed={a.color.toUpperCase() === c}
                  onClick={() => saveArea.mutate({ id: a.id, body: { color: c } })}
                  className={cn("size-4 rounded-full transition-transform", a.color.toUpperCase() === c ? "scale-110 ring-2 ring-(--fg) ring-offset-2 ring-offset-(--pane)" : "opacity-40 hover:opacity-100")}
                  style={{ background: c }}
                />
              ))}
            </div>
            <input
              aria-label="Area name"
              defaultValue={a.name}
              onBlur={(e) => e.target.value.trim() && e.target.value !== a.name && saveArea.mutate({ id: a.id, body: { name: e.target.value.trim() } })}
              className="h-9 min-w-40 flex-1 rounded-lg bg-transparent px-2 text-[15px] outline-none focus:bg-pane"
            />
            {household ? (
              <label className="flex items-center gap-2 text-[13px] text-fg-muted">
                <Users className={cn("size-3.5", a.householdId ? "text-accent" : "text-fg-faint")} />
                {a.householdId ? "Shared" : "Share"}
                <Switch
                  label={`Share ${a.name} with ${household.name}`}
                  checked={Boolean(a.householdId)}
                  onCheckedChange={(v) => {
                    if (!v && !window.confirm(`Stop sharing “${a.name}”? Others won't see it any more, and they take back what they added to it.`)) return;
                    saveArea.mutate({ id: a.id, body: { shared: v } }, { onSuccess: () => toast.success(v ? `${a.name} is shared with ${household.name}` : `${a.name} is just yours again`) });
                  }}
                />
              </label>
            ) : null}
            <button
              type="button"
              aria-label={`Delete ${a.name}`}
              onClick={() =>
                window.confirm(
                  a.householdId
                    ? `Delete the shared area “${a.name}”? Everything in it stays with whoever added it, without an area, and stops being shared.`
                    : `Delete the area “${a.name}”? Tasks and events in it stay, without an area.`,
                ) && del.mutate(a.id)
              }
              className="grid size-8 place-items-center rounded-lg text-fg-faint opacity-0 group-hover:opacity-100 hover:text-danger focus:opacity-100"
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          saveArea.mutate({ body: { name: draft.trim(), color: SWATCHES[mine.length % SWATCHES.length] } }, { onSuccess: () => setDraft("") });
        }}
      >
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="New area, like Church or Side project" aria-label="New area" />
        <Button type="submit" disabled={!draft.trim()}>
          <Plus className="size-4" />
          Add
        </Button>
      </form>
      {fromOthers.length ? (
        <>
          <h3 className="mt-8 text-[15px] font-semibold">Shared with you</h3>
          <ul className="mt-2 flex flex-col">
            {fromOthers.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-2 py-2">
                <span className="size-3 rounded-full" style={{ background: a.color }} />
                <span className="flex-1 text-[15px]">{a.name}</span>
                <span className="text-[13px] text-fg-faint">from {a.ownerName}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Section>
  );
}

function Security() {
  const qc = useQueryClient();
  const { data: passkeys, refetch: refetchPasskeys } = useQuery({
    queryKey: ["passkeys"],
    queryFn: async () => (await authClient.passkey.listUserPasskeys()).data ?? [],
  });
  const { data: sessions, refetch: refetchSessions } = useQuery({
    queryKey: ["sessions"],
    queryFn: async () => {
      const [list, current] = await Promise.all([authClient.listSessions(), authClient.getSession()]);
      return { list: list.data ?? [], currentToken: current.data?.session.token };
    },
  });
  const [pw, setPw] = useState({ current: "", next: "" });
  const [pwOpen, setPwOpen] = useState(false);

  return (
    <Section id="security" title="Sign-in & security">
      <h3 className="text-[15px] font-semibold">Passkeys</h3>
      <p className="mt-1 max-w-[60ch] text-[13px] text-fg-muted">Sign in with your fingerprint, face or device PIN instead of a password. Passkeys can't be phished.</p>
      <ul className="mt-3 flex flex-col">
        {passkeys?.map((p) => (
          <li key={p.id} className="flex items-center gap-3 py-2">
            <Fingerprint className="size-4 text-fg-faint" />
            <span className="flex-1 text-[15px]">{p.name || "Passkey"}</span>
            <span className="text-xs text-fg-faint">Added {p.createdAt ? format(new Date(p.createdAt), "d MMM yyyy") : ""}</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                if (!window.confirm("Remove this passkey? You won't be able to sign in with it any more.")) return;
                await authClient.passkey.deletePasskey({ id: p.id });
                refetchPasskeys();
              }}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <Button
        className="mt-2"
        size="sm"
        onClick={async () => {
          const res = await authClient.passkey.addPasskey({ name: `${navigator.platform || "This device"} passkey` });
          if (res?.error) toast.error("The passkey wasn't added. Your device may not support passkeys, or the prompt was cancelled.");
          else {
            toast.success("Passkey added");
            refetchPasskeys();
          }
        }}
      >
        <Plus className="size-3.5" />
        Add a passkey
      </Button>

      <h3 className="mt-9 text-[15px] font-semibold">Password</h3>
      <Button className="mt-3" size="sm" onClick={() => setPwOpen(true)}>Change password</Button>
      <Dialog open={pwOpen} onOpenChange={setPwOpen}>
        <DialogContent title="Change password" description="Other devices will be signed out.">
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const { error } = await authClient.changePassword({ currentPassword: pw.current, newPassword: pw.next, revokeOtherSessions: true });
              if (error) return toast.error(error.message ?? "Couldn't change the password. Check your current password.");
              toast.success("Password changed. Other devices were signed out.");
              setPw({ current: "", next: "" });
              setPwOpen(false);
              refetchSessions();
            }}
          >
            <Field label="Current password">{(p) => <Input {...p} type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />}</Field>
            <Field label="New password" hint="At least 10 characters">{(p) => <Input {...p} type="password" autoComplete="new-password" minLength={10} required value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />}</Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setPwOpen(false)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={pw.next.length < 10}>Change password</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <h3 className="mt-9 text-[15px] font-semibold">Signed-in devices</h3>
      <p className="mt-1 text-[13px] text-fg-muted">Sign out anything you don't recognise, like a lost phone.</p>
      <ul className="mt-3 flex flex-col">
        {sessions?.list.map((s) => {
          const current = s.token === sessions.currentToken;
          const mobile = /iphone|android|mobile/i.test(s.userAgent ?? "");
          return (
            <li key={s.id} className="flex items-center gap-3 py-2">
              {mobile ? <Smartphone className="size-4 text-fg-faint" /> : <Laptop className="size-4 text-fg-faint" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px]">{describeAgent(s.userAgent)}{current ? <span className="ml-2 text-xs text-ok">This device</span> : null}</span>
                <span className="block text-xs text-fg-faint">Last active {format(new Date(s.updatedAt), "d MMM, HH:mm")}{s.ipAddress ? `, ${s.ipAddress}` : ""}</span>
              </span>
              {current ? (
                <Button size="sm" variant="secondary" onClick={() => void signOutHere()}>
                  <LogOut className="size-3.5" />
                  Sign out
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await authClient.revokeSession({ token: s.token });
                    toast.success("Signed out that device");
                    refetchSessions();
                  }}
                >
                  Sign out
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {(sessions?.list.length ?? 0) > 1 ? (
        <Button
          size="sm"
          variant="secondary"
          className="mt-2"
          onClick={async () => {
            await authClient.revokeOtherSessions();
            toast.success("Signed out every other device");
            qc.invalidateQueries({ queryKey: ["sessions"] });
          }}
        >
          Sign out all other devices
        </Button>
      ) : null}
    </Section>
  );
}

function describeAgent(ua?: string | null) {
  if (!ua) return "Unknown device";
  const browser = /edg\//i.test(ua) ? "Edge" : /chrome\//i.test(ua) ? "Chrome" : /firefox\//i.test(ua) ? "Firefox" : /safari\//i.test(ua) ? "Safari" : "Browser";
  const os = /iphone|ipad/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /mac os x/i.test(ua) ? "macOS" : /windows/i.test(ua) ? "Windows" : /linux/i.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

function HelpSection({ prefs }: { prefs: Preferences }) {
  const { setTourOpen, setHelpOpen } = useUI();
  const update = useUpdatePreferences();
  return (
    <Section id="help" title="Help">
      <div className="divide-y divide-line">
        <Row label="Welcome tour" hint="A one-minute look at the parts of LifePilot worth knowing">
          <Button size="sm" onClick={() => setTourOpen(true)}>
            Take the tour
          </Button>
        </Row>
        <Row label="Getting started on Today" hint="First steps that tick themselves off as you go">
          <Switch
            checked={!prefs.hideGettingStarted}
            onCheckedChange={(on) => update.mutate({ hideGettingStarted: !on }, { onSuccess: () => toast.success(on ? "Shown on Today" : "Hidden", { id: "prefs" }) })}
            label="Show getting started on Today"
          />
        </Row>
        <Row label="Shortcuts and tips" hint="Keyboard shortcuts, and what the capture box understands. Press ? anywhere.">
          <Button size="sm" onClick={() => setHelpOpen(true)}>
            Show
          </Button>
        </Row>
      </div>
    </Section>
  );
}

function Data() {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [householdItems, setHouseholdItems] = useState<"take" | "leave">("take");
  const { data: home } = useHousehold();
  const inSharedHousehold = (home?.household?.members.length ?? 0) > 1;
  const [busy, setBusy] = useState(false);
  useEffect(() => setConfirm(""), [open]);
  return (
    <Section id="data" title="Your data" description="Everything you put in LifePilot belongs to you. Nothing you store is used to train AI models.">
      <div className="divide-y divide-line">
        <Row label="Export everything" hint="A zip with your tasks, events, reminders, notes, documents and settings, plus every file you uploaded">
          <a href="/api/v1/account/export" className="inline-flex h-10 items-center gap-2 rounded-ctl bg-well px-4 text-sm font-medium hover:brightness-95">
            <Download className="size-4" />
            Download
          </a>
        </Row>
        <Row label="Delete account" hint="Permanently removes your account and everything in it">
          <Button variant="ghost" className="text-danger" onClick={() => setOpen(true)}>Delete account</Button>
        </Row>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Delete your account?" description="Your tasks, events, reminders, notes, documents and settings will be deleted for good. Download an export first if you want a copy.">
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await api("/account", { method: "DELETE", body: { confirm, householdItems } });
                window.location.href = "/";
              } catch (err) {
                setBusy(false);
                toast.error(err instanceof ApiError ? err.message : "Couldn't delete the account.");
              }
            }}
          >
            {inSharedHousehold && home?.household ? <ItemsChoice value={householdItems} onChange={setHouseholdItems} household={home.household.name} deleting /> : null}
            <Field label="Type “delete my account” to confirm">{(p) => <Input {...p} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />}</Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Keep my account</Button>
              <Button type="submit" variant="danger" loading={busy} disabled={confirm.trim().toLowerCase() !== "delete my account"}>Delete everything</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Section>
  );
}
