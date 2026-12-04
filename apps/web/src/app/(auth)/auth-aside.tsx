"use client";

import { format } from "date-fns";
import { useEffect, useState } from "react";
import { Clock } from "@/components/clock";
import { useSky } from "@/components/sky/sky-provider";
import { AuthSky } from "./auth-sky";

/** The open sky beside the form: the visitor's own time and light, with the sun or moon where it is now. */
export function AuthAside() {
  const { sky, sun } = useSky();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);
  // The next sunrise or sunset, so the line says how much of the day or night is left.
  // After sunset, tomorrow's sunrise is within a minute or two of today's.
  const next: { what: string; at: Date } | null =
    now && sun?.sunrise && sun.sunset ? (now >= sun.sunrise && now < sun.sunset ? { what: "sunset", at: sun.sunset } : { what: "sunrise", at: sun.sunrise }) : null;
  return (
    <div className="relative hidden flex-col justify-end overflow-hidden p-12 text-white lg:flex" aria-hidden>
      {now ? <AuthSky sky={sky} /> : null}
      <div className="relative max-w-xl [text-shadow:0_2px_30px_rgb(0_0_40/0.25)]">
        <p className="font-display text-[clamp(5rem,9vw,9rem)] leading-[0.85] font-light tracking-[-0.04em]">
          <Clock />
        </p>
        <p className="mt-4 text-lg text-white/80">
          {now ? `${sky.phaseLabel} where you are${next ? `, ${next.what} at ${format(next.at, "H:mm")}` : ""}. ` : ""}The sky in LifePilot follows your day, so a glance tells you how much of it is left.
        </p>
      </div>
    </div>
  );
}
