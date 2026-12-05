"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useUI } from "@/components/shell/ui-context";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { useUpdatePreferences } from "@/lib/queries";
import { type Box, type Side, placeCard } from "@/lib/tour-position";

/**
 * The welcome tour: a short walk past the parts of LifePilot worth knowing.
 * Each step points at something on screen, found by its `data-tour` name
 * (an element can carry several, separated by spaces). The first visible
 * match wins, so a step can name its phone and desktop places in turn. A
 * step with nothing to point at shows its card in the middle, or is skipped
 * when it only makes sense next to its target.
 */

type Ctx = { firstName: string; narrow: boolean; via: string | null };

type Step = {
  targets?: string[];
  /** Skip the step when none of its targets is on screen. */
  optional?: boolean;
  prefer?: Side[];
  title: (c: Ctx) => string;
  body: (c: Ctx) => React.ReactNode;
};

const STEPS: Step[] = [
  {
    title: (c) => `Welcome to LifePilot, ${c.firstName}`,
    body: () => "Here’s a quick look at the parts worth knowing. It takes about a minute, and you can stop whenever you like.",
  },
  {
    targets: ["capture"],
    title: () => "Capture anything",
    body: (c) => (
      <>
        Type it the way you’d say it: “Dentist Thursday 3pm” or “Pay rent every month”. LifePilot picks out the date, time and repeat for
        you.{c.narrow ? null : <> Press <Kbd>C</Kbd> from anywhere.</>}
      </>
    ),
  },
  {
    targets: ["search"],
    title: () => "Search everything",
    body: (c) => (
      <>
        Tasks, notes, events, reminders, and the words inside your documents, all from one box.
        {c.narrow ? null : (
          <>
            {" "}
            Press <Kbd>⌘</Kbd>
            <Kbd>K</Kbd> or <Kbd>/</Kbd> to jump here.
          </>
        )}
      </>
    ),
  },
  {
    targets: ["nav-today"],
    prefer: ["right", "above", "below"],
    title: () => "Start each day here",
    body: () => "Today shows what’s due, what matters most, what’s coming up and your daily checklist. “Plan my day” fits your tasks around your events, and changes nothing until you accept.",
  },
  {
    targets: ["nav"],
    prefer: ["right", "above"],
    title: () => "Everything has a place",
    body: (c) =>
      c.narrow
        ? "Today, Tasks, Calendar and Reminders are down here. Goals, Money, Notes and Documents are in the menu behind your initial, top right."
        : "Tasks, Calendar, Reminders, Goals, Money, Notes and Documents each have a page of their own.",
  },
  {
    targets: ["nav-documents", "account"],
    prefer: ["right", "below"],
    title: () => "Documents that remind you",
    body: () => "Add IDs, leases, bills and certificates. LifePilot reads each one, finds the dates that matter, and offers to remind you before they arrive. Files are stored encrypted.",
  },
  {
    targets: ["areas"],
    optional: true,
    prefer: ["right"],
    title: () => "Areas of your life",
    body: () => "Tasks, notes and documents can belong to an area, like Work or Home. Share an area with the people you live with from Settings, under Household.",
  },
  {
    targets: ["notifications"],
    title: () => "Nothing slips past",
    body: () => "When a reminder comes due, it shows up here with a soft sound. Turn on notifications for your phone in Settings, and reminders reach you even when LifePilot is closed.",
  },
  {
    targets: ["sky"],
    title: () => "A sky that keeps time",
    body: () => "The background follows the real sky where you are, from sunrise to night. Prefer it always light or always dark? Switch it here.",
  },
  {
    targets: ["settings", "account"],
    prefer: ["right", "above", "below"],
    title: () => "Make it yours",
    body: () => "Settings has reminder emails and sounds, quiet hours, passkeys, household sharing, and a full export of your data. You can take this tour again from there too.",
  },
  {
    title: () => "You’re all set",
    body: (c) =>
      c.narrow ? (
        "Start with one thing that’s on your mind. The getting-started list on Today suggests what to try next."
      ) : (
        <>
          Start with one thing that’s on your mind. The getting-started list on Today suggests what to try next, and <Kbd>?</Kbd> shows every
          shortcut.
        </>
      ),
  },
];

function findTarget(names: string[] | undefined): { el: HTMLElement; name: string } | null {
  for (const name of names ?? []) {
    for (const el of document.querySelectorAll<HTMLElement>(`[data-tour~="${name}"]`)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { el, name };
    }
  }
  return null;
}

/** The steps that make sense on this screen right now. */
const usableSteps = () => STEPS.map((s, i) => (s.optional && !findTarget(s.targets) ? -1 : i)).filter((i) => i >= 0);

const PAD = 6;
const NARROW = 768;

export function Tour({ firstName }: { firstName: string }) {
  const { tourOpen, setTourOpen, openCapture } = useUI();
  const savePrefs = useUpdatePreferences();
  const [order, setOrder] = useState<number[]>([]);
  const [pos, setPos] = useState(0);
  const [target, setTarget] = useState<{ box: Box; name: string } | null>(null);
  const [view, setView] = useState({ width: 1024, height: 768 });
  const [card, setCard] = useState({ width: 360, height: 220 });
  const cardRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const stepIndex = order[pos] ?? 0;
  const step = STEPS[stepIndex]!;
  const last = pos === order.length - 1;
  const narrow = view.width < NARROW;

  // Opening: work out which steps apply here, and remember where focus was.
  useEffect(() => {
    if (!tourOpen) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    setOrder(usableSteps());
    setPos(0);
    return () => returnFocus.current?.focus?.();
  }, [tourOpen]);

  const finish = useCallback(
    (then?: () => void) => {
      setTourOpen(false);
      savePrefs.mutate({ tourSeen: true });
      then?.();
    },
    [setTourOpen, savePrefs],
  );

  // Follow the target as the page moves, loads or resizes.
  useEffect(() => {
    if (!tourOpen) return;
    const found = findTarget(step.targets);
    found?.el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    let frame = 0;
    let lastKey = "";
    const track = () => {
      const hit = findTarget(step.targets);
      const r = hit?.el.getBoundingClientRect();
      const next = hit && r ? { box: { top: r.top, left: r.left, width: r.width, height: r.height }, name: hit.name } : null;
      const key = JSON.stringify([next, window.innerWidth, window.innerHeight]);
      if (key !== lastKey) {
        lastKey = key;
        setTarget(next);
        setView({ width: window.innerWidth, height: window.innerHeight });
      }
      frame = requestAnimationFrame(track);
    };
    track();
    return () => cancelAnimationFrame(frame);
  }, [tourOpen, step]);

  // The card's real size, for placing it.
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    if (size.width !== card.width || size.height !== card.height) setCard(size);
  });

  // Focus the way forward on each step (once the card exists).
  useEffect(() => {
    if (tourOpen && order.length) primaryRef.current?.focus({ preventScroll: true });
  }, [tourOpen, pos, order.length]);

  const next = useCallback(() => (last ? finish() : setPos((p) => p + 1)), [last, finish]);
  const back = useCallback(() => setPos((p) => Math.max(0, p - 1)), []);

  // Keys: arrows step through, Escape ends it. The app's own shortcuts wait until the tour is over.
  useEffect(() => {
    if (!tourOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        back();
      } else if (e.key === "Tab" && cardRef.current) {
        const items = [...cardRef.current.querySelectorAll<HTMLElement>("button:not([disabled])")];
        const i = items.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
      }
      if (e.key.length === 1 || e.metaKey || e.ctrlKey) e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [tourOpen, next, back, finish]);

  if (!tourOpen || !order.length) return null;

  const ctx: Ctx = { firstName, narrow, via: target?.name ?? null };
  const hole = target
    ? { top: target.box.top - PAD, left: target.box.left - PAD, width: target.box.width + PAD * 2, height: target.box.height + PAD * 2 }
    : null;
  const place = placeCard(hole, card, view, { prefer: step.prefer });
  const radius = hole ? Math.min(16, hole.height / 2, hole.width / 2) : 0;

  return createPortal(
    <div className="fixed inset-0 z-70">
      <svg className="absolute inset-0 size-full" aria-hidden>
        <defs>
          <mask id="lp-tour-hole">
            <rect width="100%" height="100%" fill="white" />
            {hole ? <rect x={hole.left} y={hole.top} width={hole.width} height={hole.height} rx={radius} fill="black" /> : null}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgb(8 12 32 / 0.55)" mask="url(#lp-tour-hole)" />
      </svg>
      {hole ? (
        <div
          aria-hidden
          className="pointer-events-none absolute ring-2 ring-sun motion-safe:transition-all motion-safe:duration-300"
          style={{ ...hole, borderRadius: radius, boxShadow: "0 0 0 6px rgb(255 179 107 / 0.22)" }}
        />
      ) : null}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lp-tour-title"
        aria-describedby="lp-tour-body"
        className="veil veil-solid absolute w-[min(360px,calc(100vw-24px))] p-5 motion-safe:transition-[top,left] motion-safe:duration-300"
        style={{ top: place.top, left: place.left }}
      >
        <p className="text-xs font-medium tracking-wide text-fg-faint">
          {pos + 1} of {order.length}
        </p>
        <h2 id="lp-tour-title" className="mt-1 font-display text-[1.45rem] leading-snug tracking-[-0.01em]">
          {step.title(ctx)}
        </h2>
        <p id="lp-tour-body" className="mt-2 text-[14.5px] leading-relaxed text-pretty text-fg-muted">
          {step.body(ctx)}
        </p>
        <div className="mt-4 flex items-center gap-1.5" aria-hidden>
          {order.map((i, n) => (
            <span key={i} className={cn("h-1.5 rounded-full transition-all", n === pos ? "w-5 bg-accent" : "w-1.5 bg-line")} />
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2">
          {pos === 0 ? (
            <Button variant="ghost" size="sm" onClick={() => finish()}>
              Not now
            </Button>
          ) : last ? null : (
            <Button variant="ghost" size="sm" onClick={() => finish()}>
              End tour
            </Button>
          )}
          <span className="flex-1" />
          {pos > 0 ? (
            <Button variant="secondary" size="sm" onClick={back}>
              Back
            </Button>
          ) : null}
          {last ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => finish()}>
                Done
              </Button>
              <Button ref={primaryRef} variant="primary" size="sm" onClick={() => finish(() => openCapture())}>
                Capture something
              </Button>
            </>
          ) : (
            <Button ref={primaryRef} variant="primary" size="sm" onClick={next}>
              {pos === 0 ? "Show me around" : "Next"}
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
