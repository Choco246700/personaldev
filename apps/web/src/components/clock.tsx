"use client";

import { format } from "date-fns";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

/**
 * The current time, ticking on each second. It keeps its own state, so only
 * the clock re-renders every second, not the page around it. Nothing is
 * shown until it mounts, so the server's time never flashes before the
 * visitor's own.
 */
export function useSecondClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    let timer: number;
    const tick = () => {
      const d = new Date();
      setNow(d);
      // Wait until just after the next whole second, so the digits change in step with the device's own clock.
      timer = window.setTimeout(tick, 1000 - d.getMilliseconds() + 5);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, []);
  return now;
}

/**
 * Hours and minutes, with the seconds smaller and fainter beside them: the
 * time reads at a glance, and the seconds are there for whoever looks closer.
 */
export function Clock({ className, secondsClassName }: { className?: string; secondsClassName?: string }) {
  const now = useSecondClock();
  return (
    <time dateTime={now?.toISOString()} className={cn("tabular", className)} suppressHydrationWarning>
      {now ? (
        <>
          {format(now, "H:mm")}
          <span className={cn("opacity-55", secondsClassName ?? "text-[0.42em] tracking-normal")}>{format(now, ":ss")}</span>
        </>
      ) : (
        " "
      )}
    </time>
  );
}
