"use client";

import type { Sky } from "@lifepilot/core/sky";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

/**
 * The open sky beside the sign-in form, drawn for the visitor's own time:
 * the sun or moon where it is now on its arc (the lit part of the arc is the
 * part of the day or night already gone), tonight's real moon phase, clouds
 * drifting by day and the odd shooting star at night. The layers lean
 * slightly towards the pointer. Purely decorative.
 */
export function AuthSky({ sky }: { sky: Sky }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const calm = useCalm();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Parallax: the pointer's place over the panel, written to CSS variables so moving it doesn't re-render.
  useEffect(() => {
    const el = box.current?.parentElement;
    if (!el || calm || !window.matchMedia("(pointer: fine)").matches) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      box.current?.style.setProperty("--px", (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
      box.current?.style.setProperty("--py", (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
    };
    const leave = () => {
      box.current?.style.setProperty("--px", "0");
      box.current?.style.setProperty("--py", "0");
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [calm]);

  const { w, h } = size;
  const padX = w * 0.09;
  const base = Math.min(h * 0.56, h - 320);
  const amp = base - Math.max(56, h * 0.1);
  const pt = (t: number) => ({ x: padX + t * (w - padX * 2), y: base - amp * Math.sin(Math.PI * t) });
  const path = (a: number, b: number) => {
    let d = "";
    for (let i = 0; i <= 72; i++) {
      const p = pt(a + ((b - a) * i) / 72);
      d += `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }
    return d;
  };

  const night = sky.body.kind === "moon";
  const body = pt(sky.body.x);
  const cloudOpacity = night ? 0.06 : sky.phase === "dawn" || sky.phase === "dusk" ? 0.55 : 0.9;

  return (
    <div ref={box} className="pointer-events-none absolute inset-0 overflow-hidden [--px:0] [--py:0]">
      {/* Clouds, two depths. */}
      <div
        className="absolute inset-0 transition-opacity duration-[1600ms] [mask-image:linear-gradient(to_right,transparent,black_22%,black_80%,transparent)]"
        style={{ opacity: cloudOpacity }}
      >
        <Layer depth={7}>
          <Cloud top="9%" width={300} duration={210} rest={58} delay={-40} puff={0} />
          <Cloud top="31%" width={220} duration={260} rest={12} delay={-170} puff={1} />
        </Layer>
        <Layer depth={16}>
          <Cloud top="18%" width={420} duration={150} rest={30} delay={-95} puff={2} />
          <Cloud top="44%" width={330} duration={180} rest={74} delay={-20} puff={1} />
        </Layer>
      </div>

      {night && !calm ? <ShootingStars /> : null}

      {w > 0 && h > 0 ? (
        <Layer depth={4}>
          <svg width={w} height={h} className="absolute inset-0">
            <line x1={padX * 0.6} x2={w - padX * 0.6} y1={base} y2={base} stroke="white" strokeOpacity={0.16} />
            <path d={path(0, 1)} fill="none" stroke="white" strokeOpacity={0.22} strokeWidth={1.25} strokeDasharray="2 7" strokeLinecap="round" />
            <path
              d={path(0, sky.body.x)}
              fill="none"
              stroke="white"
              strokeOpacity={0.55}
              strokeWidth={1.5}
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray="1"
              className="animate-[draw-arc_1.6s_var(--ease-glide)_both]"
            />
          </svg>
          <div
            className="absolute animate-[body-in_1.2s_var(--ease-glide)_0.9s_both]"
            style={{ left: body.x, top: body.y, transform: "translate(-50%, -50%)" }}
          >
            {night ? <Moon phase={moonPhase(new Date())} /> : <Sun low={sky.body.y < 0.3} />}
          </div>
        </Layer>
      ) : null}
    </div>
  );
}

function useCalm() {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    setCalm(q.matches);
    const on = () => setCalm(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return calm;
}

/** A parallax layer: nearer layers (higher depth, in px) move further with the pointer. */
function Layer({ depth, children }: { depth: number; children: React.ReactNode }) {
  return (
    <div
      className="absolute inset-0 transition-transform duration-700 ease-out"
      style={{ transform: `translate3d(calc(var(--px) * ${depth}px), calc(var(--py) * ${depth * 0.6}px), 0)` }}
    >
      {children}
    </div>
  );
}

const PUFFS = [
  // [cx, cy, r] in a 100×40 box
  [
    [22, 26, 12],
    [40, 18, 16],
    [60, 21, 13],
    [76, 27, 9],
    [48, 29, 12],
  ],
  [
    [25, 27, 10],
    [44, 20, 14],
    [64, 24, 11],
    [52, 29, 10],
  ],
  [
    [16, 28, 9],
    [32, 21, 13],
    [52, 15, 17],
    [72, 21, 13],
    [86, 28, 8],
    [50, 29, 13],
  ],
];

/**
 * A soft cloud drifting left to right across the panel. With reduced motion
 * the animation is cut short and the cloud rests at `rest` percent across.
 */
function Cloud({ top, width, duration, rest, delay, puff }: { top: string; width: number; duration: number; rest: number; delay: number; puff: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <div
      className="absolute inset-x-0 animate-[cloud-drift_linear_infinite]"
      style={{ top, animationDuration: `${duration}s`, animationDelay: `${delay}s`, transform: `translateX(${rest}%)` }}
    >
      <svg width={width} height={width * 0.4} viewBox="0 0 100 40" className="-translate-x-1/2 overflow-visible">
        <defs>
          <filter id={id} x="-30%" y="-60%" width="160%" height="220%">
            <feGaussianBlur stdDeviation="3.2" />
          </filter>
        </defs>
        <g filter={`url(#${id})`} style={{ fill: "color-mix(in oklab, white 82%, var(--sky-glow))" }}>
          {PUFFS[puff]!.map(([cx, cy, r], i) => (
            <circle key={i} cx={cx} cy={cy} r={r} opacity={0.5} />
          ))}
        </g>
      </svg>
    </div>
  );
}

function Sun({ low }: { low: boolean }) {
  const edge = low ? "#FF9C63" : "#FFD48F";
  return (
    <div className="relative grid size-14 place-items-center">
      <div
        className="absolute size-[300px] rounded-full opacity-60 transition-[background] duration-[1600ms]"
        style={{ background: `radial-gradient(closest-side, color-mix(in oklab, ${edge} 55%, transparent), transparent)` }}
      />
      <div
        className="size-14 rounded-full shadow-[0_0_60px_10px_rgb(255_220_160/0.45)]"
        style={{ background: `radial-gradient(circle at 42% 38%, #FFFDF6 0%, #FFF1CF 45%, ${edge} 100%)` }}
      />
    </div>
  );
}

/** The moon lit as it is tonight: `phase` 0 is new, 0.5 full, waxing before that. */
function Moon({ phase }: { phase: number }) {
  const r = 22;
  const k = Math.cos(2 * Math.PI * phase);
  const rx = Math.abs(k) * r;
  const waxing = phase < 0.5;
  // Lit limb (right half while waxing, left while waning), then back along the terminator.
  const limb = waxing ? `A${r},${r} 0 0 1 0,${r}` : `A${r},${r} 0 0 0 0,${r}`;
  const bulgesRight = waxing ? phase < 0.25 : phase < 0.75;
  const lit = `M0,${-r} ${limb} A${rx.toFixed(2)},${r} 0 0 ${bulgesRight ? 0 : 1} 0,${-r}Z`;
  return (
    <div className="relative grid size-14 place-items-center">
      <div className="absolute size-[260px] rounded-full bg-[radial-gradient(closest-side,rgb(200_210_255/0.18),transparent)]" />
      <svg width={56} height={56} viewBox="-28 -28 56 56" className="drop-shadow-[0_0_18px_rgb(220_228_255/0.45)]">
        <defs>
          <radialGradient id="moon-lit" cx="40%" cy="38%" r="70%">
            <stop offset="0%" stopColor="#FBFAF2" />
            <stop offset="100%" stopColor="#D9DCE8" />
          </radialGradient>
        </defs>
        {/* Earthshine: the unlit part stays faintly visible. */}
        <circle r={r} fill="rgb(210 220 255 / 0.10)" />
        <path d={lit} fill="url(#moon-lit)" />
        <circle cx={-6} cy={-5} r={4} fill="rgb(120 130 160 / 0.13)" />
        <circle cx={7} cy={6} r={5.5} fill="rgb(120 130 160 / 0.10)" />
        <circle cx={4} cy={-10} r={2.5} fill="rgb(120 130 160 / 0.12)" />
      </svg>
    </div>
  );
}

/** Fraction of the way through the lunar cycle, from a known new moon (6 Jan 2000, 18:14 UTC). */
export function moonPhase(at: Date): number {
  const SYNODIC = 29.530588853;
  const days = (at.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000;
  return (((days / SYNODIC) % 1) + 1) % 1;
}

/** Now and then a streak crosses the upper sky. */
function ShootingStars() {
  const [star, setStar] = useState<{ key: number; x: number; y: number; angle: number } | null>(null);
  useEffect(() => {
    let timer = 0;
    const next = () => {
      timer = window.setTimeout(
        () => {
          if (document.visibilityState === "visible") {
            setStar({ key: Date.now(), x: 15 + Math.random() * 60, y: 4 + Math.random() * 26, angle: 18 + Math.random() * 22 });
          }
          next();
        },
        7000 + Math.random() * 9000,
      );
    };
    timer = window.setTimeout(() => {
      setStar({ key: Date.now(), x: 30, y: 12, angle: 26 });
      next();
    }, 2600);
    return () => window.clearTimeout(timer);
  }, []);
  if (!star) return null;
  return (
    <div key={star.key} className="absolute" style={{ left: `${star.x}%`, top: `${star.y}%`, transform: `rotate(${star.angle}deg)` }}>
      <div className="h-[1.5px] w-[130px] animate-[meteor_1.1s_ease-out_both] rounded-full bg-[linear-gradient(to_left,white,transparent)]" />
    </div>
  );
}
