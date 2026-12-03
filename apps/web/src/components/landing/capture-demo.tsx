"use client";

import { parseCapture } from "@lifepilot/core/capture";
import { useEffect, useMemo, useState } from "react";
import { CaptureInput } from "@/components/capture/capture-input";
import { CapturePreview, type Resolution } from "@/components/capture/capture-preview";
import { useMounted } from "@/lib/use-mounted";

const SAMPLES = [
  "Remind me to submit my assignment next Thursday",
  "Call mum tomorrow at 7",
  "Lunch with Ama friday 1pm-2pm",
  "Pay rent 01/02 every month #home !!",
  "Revise chapter 4 tomorrow for 90m p1",
];

/** The real capture parser, running in the visitor's browser. Nothing is saved. */
export function CaptureDemo() {
  const mounted = useMounted();
  const [text, setText] = useState("");
  const [typed, setTyped] = useState(false);
  const [answers, setAnswers] = useState<Resolution>({});
  const now = useMemo(() => new Date(), []);

  // Type the samples out, one after another, until the visitor takes over.
  useEffect(() => {
    if (!mounted || typed) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setText(SAMPLES[0]!);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const play = (idx: number) => {
      const target = SAMPLES[idx % SAMPLES.length]!;
      let i = 0;
      setAnswers({});
      setText("");
      const tick = () => {
        i++;
        setText(target.slice(0, i));
        timer = i < target.length ? setTimeout(tick, 38 + Math.random() * 40) : setTimeout(() => play(idx + 1), 3200);
      };
      timer = setTimeout(tick, 500);
    };
    play(0);
    return () => clearTimeout(timer);
  }, [mounted, typed]);

  const result = useMemo(() => (text.trim() ? parseCapture(text, { now }) : null), [text, now]);

  return (
    <div className="veil p-5 sm:p-7">
      <CaptureInput
        value={text}
        onChange={(v) => {
          setTyped(true);
          setAnswers({});
          setText(v);
        }}
        onSubmit={() => {}}
        result={result}
        placeholder="Type anything you need to remember"
        ariaLabel="Try typing a task"
      />
      <div className="mt-4 min-h-[76px]">
        {result ? (
          <CapturePreview result={result} answers={answers} onAnswer={(id, i) => { setTyped(true); setAnswers((a) => ({ ...a, [id]: i })); }} now={now} />
        ) : null}
      </div>
      <p className="mt-3 text-[13px] text-fg-faint">{typed ? "This runs in your browser. Nothing you type here is sent anywhere." : "Click and type your own."}</p>
    </div>
  );
}
