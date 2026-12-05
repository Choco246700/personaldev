"use client";

import { guessCurrency } from "@lifepilot/core/money";
import type { SkyMode } from "@lifepilot/core/schemas";
import { Bell, CalendarDays, CheckCircle2, FileText, LogOut, Moon, NotebookPen, Plus, Search, Settings, Sun, SunMoon, Target, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { EventDialog } from "@/components/calendar/event-dialog";
import { CaptureDialog } from "@/components/capture/capture-dialog";
import { LogoMark } from "@/components/brand";
import { Providers } from "@/components/providers";
import { useSky } from "@/components/sky/sky-provider";
import { TaskSheet } from "@/components/tasks/task-sheet";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Kbd } from "@/components/ui/misc";
import { signOutHere } from "@/lib/sign-out";
import { cn } from "@/lib/cn";
import { toast } from "sonner";
import { useAreas, useHousehold, usePreferences, useReminders, useUpdatePreferences, useWorkerStatus } from "@/lib/queries";
import { ReminderPoller } from "./reminder-poller";
import { Tour } from "@/components/tour/tour";
import { HelpDialog } from "./help-dialog";
import { SearchPalette } from "./search-palette";
import { UIProvider, useUI } from "./ui-context";

const NAV = [
  { href: "/today", label: "Today", icon: Sun },
  { href: "/tasks", label: "Tasks", icon: CheckCircle2 },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/reminders", label: "Reminders", icon: Bell },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/money", label: "Money", icon: Wallet },
  { href: "/notes", label: "Notes", icon: NotebookPen },
  { href: "/documents", label: "Documents", icon: FileText },
] as const;

export interface ShellUser {
  name: string;
  email: string;
}

export function AppShell({ user, children }: { user: ShellUser; children: React.ReactNode }) {
  return (
    <Providers>
      <UIProvider>
        <ShellInner user={user}>{children}</ShellInner>
      </UIProvider>
    </Providers>
  );
}

function ShellInner({ user, children }: { user: ShellUser; children: React.ReactNode }) {
  const { openCapture, setSearchOpen, setTourOpen, setHelpOpen } = useUI();
  const { data: prefs } = usePreferences();

  // A new account gets the welcome tour once, after the page has settled.
  const firstVisit = prefs !== undefined && !prefs.tourSeen;
  useEffect(() => {
    if (!firstVisit) return;
    const t = setTimeout(() => setTourOpen(true), 700);
    return () => clearTimeout(t);
  }, [firstVisit, setTourOpen]);
  const { setMode, setPlace } = useSky();
  const savePrefs = useUpdatePreferences();

  // A new account starts in the currency of the browser's region; Settings can change it.
  const needsCurrency = prefs !== undefined && prefs.currency === null;
  useEffect(() => {
    if (!needsCurrency) return;
    savePrefs.mutate({ currency: guessCurrency({ languages: navigator.languages, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsCurrency]);

  // A household invitation waiting: say so once per invitation, wherever the person is in the app.
  const { data: home } = useHousehold();
  const pathname = usePathname();
  const invitation = home?.household ? undefined : home?.invitations[0];
  useEffect(() => {
    if (!invitation || pathname === "/settings") return;
    const seen = `lp-invite-${invitation.id}`;
    if (localStorage.getItem(seen)) return;
    localStorage.setItem(seen, "1");
    toast(`${invitation.invitedBy ?? "Someone"} invited you to ${invitation.household}`, {
      description: "Join to share areas and documents with them.",
      duration: 12_000,
      action: { label: "See it", onClick: () => window.location.assign("/settings#household") },
    });
  }, [invitation, pathname]);

  // The account's sky preference wins over the device's.
  useEffect(() => {
    if (prefs?.skyMode) setMode(prefs.skyMode);
  }, [prefs?.skyMode, setMode]);
  // Sun times follow the saved location; without one they're estimated from the time zone.
  const lat = prefs?.location?.lat;
  const lon = prefs?.location?.lon;
  const loaded = Boolean(prefs);
  useEffect(() => {
    if (!loaded) return;
    setPlace(lat !== undefined && lon !== undefined ? { lat, lon } : null);
  }, [loaded, lat, lon, setPlace]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "c" || e.key === "n")) {
        e.preventDefault();
        openCapture();
      } else if (!typing && e.key === "/") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (!typing && e.key === "?") {
        e.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openCapture, setSearchOpen, setHelpOpen]);

  return (
    <div className="flex min-h-dvh gap-3 p-0 md:p-3">
      <Sidebar user={user} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar user={user} />
        {process.env.NODE_ENV === "development" ? <WorkerBanner /> : null}
        <main id="main" className="flex-1 px-3 pb-28 md:px-0 md:pb-0">
          {children}
        </main>
      </div>
      <MobileNav />
      <CaptureDialog />
      <SearchPalette />
      <HelpDialog />
      <Tour firstName={user.name.trim().split(/\s+/)[0] || user.name} />
      <TaskSheet />
      <EventDialog />
      <ReminderPoller />
    </div>
  );
}

function Sidebar({ user }: { user: ShellUser }) {
  const pathname = usePathname();
  const { data: areas } = useAreas();
  const { data: reminders } = useReminders();
  const waiting = reminders?.active.filter((r) => r.status === "fired").length ?? 0;

  return (
    <aside
      className="sticky top-3 hidden h-[calc(100dvh-24px)] w-58 shrink-0 flex-col rounded-[26px] border border-white/8 bg-[rgb(9_15_40/0.78)] p-3 text-white shadow-[0_30px_80px_-30px_rgb(0_0_0/0.5)] backdrop-blur-2xl md:flex"
      aria-label="Main"
    >
      <Link href="/today" className="flex items-center gap-2.5 px-2.5 pt-1.5 pb-5">
        <LogoMark className="size-7 text-white" />
        <span className="font-display text-[21px] leading-none font-medium tracking-[-0.02em]">LifePilot</span>
      </Link>

      <nav className="flex flex-col gap-0.5" data-tour="nav">
        {NAV.map((n) => {
          const active = pathname === n.href || pathname.startsWith(`${n.href}/`);
          return (
            <Link
              key={n.href}
              href={n.href}
              data-tour={`nav-${n.href.slice(1)}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group relative flex h-10 items-center gap-3 rounded-[12px] px-3 text-[14.5px] transition-colors",
                active ? "bg-white/11 text-white" : "text-white/62 hover:bg-white/6 hover:text-white",
              )}
            >
              {active ? <span className="absolute top-2.5 bottom-2.5 left-0 w-0.75 rounded-full bg-sun" /> : null}
              <n.icon className="size-4.5" strokeWidth={1.8} />
              {n.label}
              {n.href === "/reminders" && waiting > 0 ? (
                <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-sun px-1.5 text-[11px] font-semibold text-zenith tabular">{waiting}</span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {areas?.length ? (
        <div className="mt-7" data-tour="areas">
          <p className="px-3 pb-2 text-xs text-white/40">Areas</p>
          <div className="flex flex-col gap-0.5">
            {areas.map((a) => (
              <Link
                key={a.id}
                href={`/tasks?view=all&area=${a.id}`}
                className="flex h-9 items-center gap-3 rounded-[10px] px-3 text-[14px] text-white/62 transition-colors hover:bg-white/6 hover:text-white"
              >
                <span className="size-2.5 rounded-full" style={{ background: a.color, boxShadow: `0 0 10px ${a.color}` }} />
                <span className="truncate">{a.name}</span>
                {a.householdId ? <Users className="ml-auto size-3.5 shrink-0 text-white/35" aria-label="shared" /> : null}
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-auto flex flex-col gap-0.5">
        <Link
          href="/settings"
          data-tour="settings"
          aria-current={pathname.startsWith("/settings") ? "page" : undefined}
          className={cn(
            "flex h-10 items-center gap-3 rounded-[12px] px-3 text-[14.5px] transition-colors",
            pathname.startsWith("/settings") ? "bg-white/11 text-white" : "text-white/62 hover:bg-white/6 hover:text-white",
          )}
        >
          <Settings className="size-4.5" strokeWidth={1.8} />
          Settings
        </Link>
        <div className="mt-2 flex items-center gap-3 rounded-[14px] bg-white/5 p-2.5">
          <span className="grid size-8 place-items-center rounded-full bg-linear-to-br from-flight to-aurora text-[13px] font-semibold">
            {user.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-medium">{user.name}</span>
            <span className="block truncate text-xs text-white/45">{user.email}</span>
          </span>
          <button
            type="button"
            onClick={() => void signOutHere()}
            aria-label="Sign out"
            title="Sign out"
            className="grid size-8 shrink-0 place-items-center rounded-[10px] text-white/50 transition-colors hover:bg-white/8 hover:text-white"
          >
            <LogOut className="size-4" strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </aside>
  );
}

function SkySwitch() {
  const { mode, setMode } = useSky();
  const update = useUpdatePreferences();
  const next: Record<SkyMode, SkyMode> = { live: "day", day: "night", night: "live" };
  const label = { live: "Sky follows the time of day", day: "Always day", night: "Always night" }[mode];
  const Icon = { live: SunMoon, day: Sun, night: Moon }[mode];
  return (
    <button
      type="button"
      onClick={() => {
        const m = next[mode];
        setMode(m);
        update.mutate({ skyMode: m });
      }}
      data-tour="sky"
      title={`${label}. Click to change.`}
      aria-label={`${label}. Change sky mode`}
      className="grid size-10 place-items-center rounded-ctl text-fg-muted transition-colors hover:bg-well hover:text-fg"
    >
      <Icon className="size-4.5" />
    </button>
  );
}

function TopBar({ user }: { user: ShellUser }) {
  const { openCapture, setSearchOpen } = useUI();
  const router = useRouter();
  const { data: reminders } = useReminders();
  const waiting = reminders?.active.filter((r) => r.status === "fired") ?? [];

  return (
    <header className="sticky top-[env(safe-area-inset-top)] z-30 flex h-16 items-center gap-2 px-3 md:static md:mb-3 md:h-14 md:px-0">
      <Link href="/today" className="md:hidden" aria-label="Today">
        <LogoMark className="size-8" />
      </Link>
      <button
        type="button"
        onClick={() => setSearchOpen(true)}
        data-tour="search"
        className="veil ml-1 flex h-11 max-w-md flex-1 items-center gap-3 rounded-full! px-4 text-left text-[14.5px] text-fg-faint transition-colors hover:text-fg-muted md:ml-0"
      >
        <Search className="size-4" />
        <span className="flex-1 truncate">Search everything</span>
        <span className="hidden items-center gap-1 sm:flex">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>
      <div className="ml-auto flex items-center gap-1">
        <SkySwitch />
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              data-tour="notifications"
              aria-label={waiting.length ? `${waiting.length} reminders need attention` : "Notifications"}
              className="relative grid size-10 place-items-center rounded-ctl text-fg-muted hover:bg-well hover:text-fg"
            >
              <Bell className="size-4.5" />
              {waiting.length ? <span className="absolute top-2 right-2 size-2 rounded-full bg-sun ring-2 ring-(--veil)" /> : null}
            </button>
          </MenuTrigger>
          <MenuContent className="w-72">
            <MenuLabel>{waiting.length ? "Needs your attention" : "You're all caught up"}</MenuLabel>
            {waiting.slice(0, 6).map((r) => (
              <MenuItem key={r.id} icon={<Bell />} onSelect={() => router.push("/reminders")}>
                <span className="truncate">{r.title}</span>
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem onSelect={() => router.push("/reminders")}>All reminders</MenuItem>
          </MenuContent>
        </Menu>
        <Button variant="primary" className="ml-1 hidden rounded-full! md:inline-flex" onClick={() => openCapture()} data-tour="capture">
          <Plus className="size-4" strokeWidth={2.4} />
          Capture
          <Kbd>C</Kbd>
        </Button>
        <Menu>
          <MenuTrigger asChild>
            <button type="button" aria-label="Account" data-tour="account" className="ml-1 grid size-10 place-items-center rounded-full md:hidden">
              <span className="grid size-8 place-items-center rounded-full bg-linear-to-br from-flight to-aurora text-[13px] font-semibold text-white">
                {user.name.slice(0, 1).toUpperCase()}
              </span>
            </button>
          </MenuTrigger>
          <MenuContent>
            <MenuLabel>{user.email}</MenuLabel>
            <MenuItem icon={<Settings />} onSelect={() => router.push("/settings")}>Settings</MenuItem>
            <MenuItem icon={<NotebookPen />} onSelect={() => router.push("/notes")}>Notes</MenuItem>
            <MenuItem icon={<FileText />} onSelect={() => router.push("/documents")}>Documents</MenuItem>
            <MenuSeparator />
            <MenuItem icon={<LogOut />} onSelect={() => void signOutHere()}>Sign out</MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </header>
  );
}

function MobileNav() {
  const pathname = usePathname();
  const { openCapture } = useUI();
  const items = [NAV[0], NAV[1], null, NAV[2], NAV[3]] as const;
  return (
    <nav
      aria-label="Main"
      data-tour="nav"
      className="veil fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 flex h-16 items-center justify-around rounded-3xl! px-2 md:hidden"
    >
      {items.map((n, i) =>
        n ? (
          <Link
            key={n.href}
            href={n.href}
            data-tour={`nav-${n.href.slice(1)}`}
            aria-current={pathname.startsWith(n.href) ? "page" : undefined}
            className={cn("flex w-14 flex-col items-center gap-1 text-[11px]", pathname.startsWith(n.href) ? "text-accent" : "text-fg-muted")}
          >
            <n.icon className="size-5.25" strokeWidth={pathname.startsWith(n.href) ? 2.2 : 1.8} />
            {n.label}
          </Link>
        ) : (
          <button
            key={`capture-${i}`}
            type="button"
            onClick={() => openCapture()}
            aria-label="Capture"
            data-tour="capture"
            className="-mt-7 grid size-14 place-items-center rounded-full bg-accent text-accent-fg shadow-[0_12px_30px_-8px_color-mix(in_oklab,var(--accent)_80%,transparent),inset_0_1px_0_rgb(255_255_255/0.3)] active:scale-95"
          >
            <Plus className="size-6" strokeWidth={2.4} />
          </button>
        ),
      )}
    </nav>
  );
}

/**
 * In development only: says when the background worker isn't running (or
 * can't send email), since that's what silently holds up emails, reminders
 * while the app is closed, and document reading.
 */
function WorkerBanner() {
  const { data } = useWorkerStatus();
  const [hidden, setHidden] = useState(false);
  if (!data || hidden) return null;
  const problem = !data.mail
    ? "SMTP_HOST isn't set, so emails stay queued."
    : !data.worker
      ? `The background worker isn't running, so document reading${data.reminders ? "" : " and reminders while LifePilot is closed"} ${data.reminders ? "is" : "are"} on hold.`
      : !data.reminders
        ? "The background worker is running, but WORKER_SECRET isn't set, so reminders don't fire while LifePilot is closed."
        : null;
  if (!problem) return null;
  return (
    <div role="status" className="mx-3 mb-3 flex items-center gap-3 rounded-[14px] bg-warn/15 px-4 py-2.5 text-[13px] md:mx-0">
      <span className="min-w-0 flex-1">
        {problem}
        {!data.worker ? <> Start it with <code className="rounded bg-well px-1.5 py-0.5 font-mono text-[12px]">pnpm worker</code>, or run everything with <code className="rounded bg-well px-1.5 py-0.5 font-mono text-[12px]">pnpm dev</code>.</> : null}
        {data.emailsWaiting ? ` ${data.emailsWaiting} of your emails ${data.emailsWaiting === 1 ? "is" : "are"} waiting.` : ""}
      </span>
      <button type="button" onClick={() => setHidden(true)} className="text-fg-muted hover:text-fg">Hide</button>
    </div>
  );
}
