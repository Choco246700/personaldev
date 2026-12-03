"use client";

import type { SkyMode } from "@lifepilot/core/schemas";
import { PINNED_HOURS, hourOf, skyAt, type Sky } from "@lifepilot/core/sky";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

interface SkyContextValue {
  sky: Sky;
  mode: SkyMode;
  setMode: (m: SkyMode) => void;
  /** Preview the sky at a given hour (landing page scrubber). `null` returns to the mode. */
  preview: (hour: number | null) => void;
  previewing: boolean;
}

const SkyContext = createContext<SkyContextValue | null>(null);
export const SKY_STORAGE_KEY = "lp-sky";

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

  const sky = useMemo(() => skyAt(previewHour ?? hourFor(mode, now)), [mode, now, previewHour]);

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

  const value = useMemo(
    () => ({ sky, mode, setMode, preview, previewing: previewHour !== null }),
    [sky, mode, setMode, preview, previewHour],
  );
  return <SkyContext.Provider value={value}>{children}</SkyContext.Provider>;
}

export function useSky() {
  const ctx = useContext(SkyContext);
  if (!ctx) throw new Error("useSky must be used inside <SkyProvider>");
  return ctx;
}
