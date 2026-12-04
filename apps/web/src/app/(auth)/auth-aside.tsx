"use client";

import { format } from "date-fns";
import { useEffect, useState } from "react";
import { useSky } from "@/components/sky/sky-provider";
import { AuthSky } from "./auth-sky";

/** The open sky beside the form: the visitor's own time and light, with the sun or moon where it is now. */
export function AuthAside() {
  const { sky } = useSky();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="relative hidden flex-col justify-end overflow-hidden p-12 text-white lg:flex" aria-hidden>
      {now ? <AuthSky sky={sky} /> : null}
      <div className="relative max-w-xl [text-shadow:0_2px_30px_rgb(0_0_40/0.25)]">
        <p className="font-display text-[clamp(5rem,9vw,9rem)] leading-[0.85] font-light tracking-[-0.04em] tabular">
          {now ? format(now, "H:mm") : " "}
        </p>
        <p className="mt-4 text-lg text-white/80">
          {now ? `${sky.phaseLabel} where you are. ` : ""}The sky in LifePilot follows your day, so a glance tells you how much of it is left.
        </p>
      </div>
    </div>
  );
}
