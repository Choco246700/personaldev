"use client";

import type { CaptureResult, TokenType } from "@lifepilot/core/capture";
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";

const TOKEN_STYLE: Record<TokenType, string> = {
  date: "bg-[color-mix(in_oklab,var(--color-flight)_20%,transparent)] shadow-[0_0_0_2px_color-mix(in_oklab,var(--color-flight)_20%,transparent)]",
  recurrence: "bg-[color-mix(in_oklab,var(--color-flight)_20%,transparent)] shadow-[0_0_0_2px_color-mix(in_oklab,var(--color-flight)_20%,transparent)]",
  tag: "bg-[color-mix(in_oklab,var(--color-aurora)_20%,transparent)] shadow-[0_0_0_2px_color-mix(in_oklab,var(--color-aurora)_20%,transparent)]",
  priority: "bg-sun/30 shadow-[0_0_0_2px_color-mix(in_oklab,var(--color-sun)_30%,transparent)]",
  duration: "bg-ok/18 shadow-[0_0_0_2px_color-mix(in_oklab,var(--color-ok)_18%,transparent)]",
  intent: "bg-well shadow-[0_0_0_2px_var(--well)]",
};

interface Props {
  value: string;
  onChange: (v: string) => void;
  result: CaptureResult | null;
  onSubmit?: () => void;
  onEscape?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  size?: "md" | "lg";
  ariaLabel?: string;
}

/**
 * A textarea with a highlight layer behind it. The text itself is transparent
 * so the caret and selection stay native, while the layer underneath marks
 * every phrase the parser understood.
 */
export const CaptureInput = forwardRef<HTMLTextAreaElement, Props>(function CaptureInput(
  { value, onChange, result, onSubmit, onEscape, placeholder, autoFocus, className, size = "lg", ariaLabel = "Capture" },
  ref,
) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ta.current!);

  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  const segments: React.ReactNode[] = [];
  let cursor = 0;
  for (const [i, t] of [...(result?.tokens ?? [])].sort((a, b) => a.start - b.start).entries()) {
    if (t.start < cursor || t.end > value.length) continue;
    segments.push(value.slice(cursor, t.start));
    segments.push(
      <mark key={i} className={cn("rounded-[5px] text-transparent", TOKEN_STYLE[t.type])}>
        {value.slice(t.start, t.end)}
      </mark>,
    );
    cursor = t.end;
  }
  segments.push(value.slice(cursor));

  const type = size === "lg" ? "text-[22px] leading-[1.45] tracking-[-0.01em]" : "text-[17px] leading-normal";

  return (
    <div className={cn("relative", className)}>
      <div
        ref={layer}
        aria-hidden
        className={cn("pointer-events-none absolute inset-0 wrap-break-word whitespace-pre-wrap text-transparent", type)}
      >
        {segments}
        {"​"}
      </div>
      <textarea
        ref={ta}
        rows={1}
        value={value}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        placeholder={placeholder}
        spellCheck
        onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSubmit?.();
          } else if (e.key === "Escape") {
            onEscape?.();
          }
        }}
        onScroll={(e) => {
          if (layer.current) layer.current.scrollTop = e.currentTarget.scrollTop;
        }}
        className={cn(
          "relative block w-full resize-none overflow-hidden bg-transparent text-fg caret-accent outline-none placeholder:text-fg-faint",
          type,
        )}
      />
    </div>
  );
});
