"use client";

import type { SkyMode } from "@lifepilot/core/schemas";
import { PINNED_HOURS, hourOf, skyAt, type Sky } from "@lifepilot/core/sky";
import { placeForZone, sunHours, type Place, type SunTimes } from "@lifepilot/core/sun";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

interface SkyContextValue {
  sky: Sky;
  mode: SkyMode;
  setMode: (m: SkyMode) => void;
  /** Preview the sky at a given hour (landing page scrubber). `null` returns to the mode. */
  preview: (hour: number | null) => void;
  previewing: boolean;
  /** Today's sun where the visitor is; null when there's no place to work it out for (time zone UTC). */
  sun: (SunTimes & { source: "location" | "timezone" }) | null;
  /** A saved location for sun times, or null to estimate from the time zone. */
  setPlace: (p: Place | null) => void;
}

const SkyContext = createContext<SkyContextValue | null>(null);
export const SKY_STORAGE_KEY = "lp-sky";
/** The saved location (set from preferences), kept on the device for signed-out pages. */
const PLACE_KEY = "lp-place";
/** Today's sunrise and sunset hours, read by the pre-hydration script (sky-boot.tsx). */
const SUN_KEY = "lp-sun";

function readPlace(): Place | null {
  try {
    const p = JSON.parse(localStorage.getItem(PLACE_KEY) ?? "null");
    return p && typeof p.lat === "number" && typeof p.lon === "number" ? p : null;
  } catch {
    return null;
  }
}

export function applySky(sky: Sky) {
  const root = document.documentElement;
  root.style.setProperty("--sky-zenith", sky.zenith);
  root.style.setProperty("--sky-mid", sky.mid);
  root.style.setProperty("--sky-horizon", sky.horizon);
  root.style.setProperty("--sky-glow", sky.glow);
  root.style.setProperty("--sky-stars", sky.stars.toFixed(3));
  root.style.setProperty("--body-x", `${(8 + sky.body.x * 84).toFixed(2)}%`);
  root.style.setProperty("--body-y", `${(70 - sky.body.y * 58).toFixed(2)}%`);
  root.dataset.sky = sky.dark ? "night" : "day";
  root.dataset.phase = sky.phase;
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute("content", sky.zenith);
}

function hourFor(mode: SkyMode, now: Date) {
  return mode === "live" ? hourOf(now) : PINNED_HOURS[mode as keyof typeof PINNED_HOURS];
}

export function SkyProvider({ children, initialMode }: { children: React.ReactNode; initialMode?: SkyMode }) {
  const [mode, setModeState] = useState<SkyMode>(initialMode ?? "live");
  const [now, setNow] = useState(() => new Date());
  const [previewHour, setPreviewHour] = useState<number | null>(null);
  const [place, setPlaceState] = useState<Place | null>(null);
  const [zone, setZone] = useState<string | null>(null);

  useEffect(() => {
    setPlaceState(readPlace());
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);

  const setPlace = useCallback((p: Place | null) => {
    setPlaceState(p);
    if (p) localStorage.setItem(PLACE_KEY, JSON.stringify(p));
    else localStorage.removeItem(PLACE_KEY);
  }, []);

  // Today's sun, recomputed when the date changes or the place does.
  const day = now.toDateString();
  const sunToday = useMemo(() => {
    const where = place ?? placeForZone(zone);
    if (!where) return null;
    return { ...sunHours(new Date(day), where), source: place ? ("location" as const) : ("timezone" as const) };
  }, [place, zone, day]);

  useEffect(() => {
    if (sunToday) localStorage.setItem(SUN_KEY, JSON.stringify([+sunToday.sunrise.toFixed(3), +sunToday.sunset.toFixed(3)]));
  }, [sunToday]);

  // Pick up the stored mode (set by the inline boot script) after hydration.
  useEffect(() => {
    if (initialMode) return;
    const stored = localStorage.getItem(SKY_STORAGE_KEY) as SkyMode | null;
    if (stored === "live" || stored === "day" || stored === "night") setModeState(stored);
  }, [initialMode]);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 60_000);
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const sky = useMemo(() => {
    const opts = sunToday ? { sunrise: sunToday.sunrise, sunset: sunToday.sunset } : {};
    if (previewHour !== null) return skyAt(previewHour, opts);
    // "Always day" and "Always night" are the canonical midday and night skies.
    return mode === "live" ? skyAt(hourOf(now), opts) : skyAt(hourFor(mode, now));
  }, [mode, now, previewHour, sunToday]);

  useEffect(() => {
    applySky(sky);
  }, [sky]);

  const setMode = useCallback((m: SkyMode) => {
    setModeState(m);
    localStorage.setItem(SKY_STORAGE_KEY, m);
  }, []);

  const preview = useCallback((hour: number | null) => {
    const root = document.documentElement;
    if (hour === null) delete root.dataset.scrubbing;
    else root.dataset.scrubbing = "";
    setPreviewHour(hour);
  }, []);

  const sun = useMemo(() => (sunToday ? { ...sunToday.times, source: sunToday.source } : null), [sunToday]);
  const value = useMemo(
    () => ({ sky, mode, setMode, preview, previewing: previewHour !== null, sun, setPlace }),
    [sky, mode, setMode, preview, previewHour, sun, setPlace],
  );
  return <SkyContext.Provider value={value}>{children}</SkyContext.Provider>;
}

export function useSky() {
  const ctx = useContext(SkyContext);
  if (!ctx) throw new Error("useSky must be used inside <SkyProvider>");
  return ctx;
}
