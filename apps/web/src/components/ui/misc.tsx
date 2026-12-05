"use client";

import { Switch as S } from "radix-ui";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

/** The round task check. Fills with the area colour and draws its tick. */
export function TaskCheck({
  checked,
  onChange,
  color = "var(--accent)",
  label,
  size = 22,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  color?: string;
  label: string;
  size?: number;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="group relative grid shrink-0 place-items-center rounded-full transition-transform active:scale-90"
      style={{ width: size, height: size }}
    >
      <span
        className="absolute inset-0 rounded-full border-[1.75px] transition-[background,border-color] duration-200"
        style={{ borderColor: color, background: checked ? color : "transparent" }}
      />
      <span
        className="absolute inset-0.75 rounded-full opacity-0 transition-opacity group-hover:opacity-20"
        style={{ background: checked ? "transparent" : color }}
      />
      <Check
        className={cn("relative size-[62%] text-white transition-[opacity,transform] duration-200", checked ? "scale-100 opacity-100" : "scale-50 opacity-0")}
        strokeWidth={3.2}
      />
    </button>
  );
}

export function Chip({
  children,
  tone = "neutral",
  className,
  ...rest
}: { tone?: "neutral" | "accent" | "warn" | "danger" | "ok" | "sun" } & React.HTMLAttributes<HTMLSpanElement>) {
  const tones = {
    neutral: "bg-well text-fg-muted",
    accent: "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] text-accent",
    warn: "bg-warn/15 text-[color-mix(in_oklab,var(--color-warn)_80%,var(--fg))]",
    danger: "bg-danger/12 text-danger",
    ok: "bg-ok/14 text-ok",
    sun: "bg-sun/20 text-[color-mix(in_oklab,var(--color-sun-deep)_85%,var(--fg))]",
  };
  return (
    <span
      className={cn("inline-flex h-6 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap tabular", tones[tone], className)}
      {...rest}
    >
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded-md border border-line-strong px-1 font-sans text-[11px] font-medium text-fg-faint">
      {children}
    </kbd>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <S.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      aria-label={label}
      disabled={disabled}
      className="relative h-6 w-10 shrink-0 rounded-full bg-line-strong transition-colors disabled:opacity-50 data-[state=checked]:bg-accent"
    >
      <S.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform duration-200 data-[state=checked]:translate-x-4.5" />
    </S.Root>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode }[];
  label: string;
  size?: "sm" | "md";
}) {
  return (
    <div role="radiogroup" aria-label={label} className="well inline-flex p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-[9px] font-medium transition-[background,color,box-shadow] duration-150",
            size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-[13px]",
            value === o.value ? "bg-pane text-fg shadow-[0_1px_3px_rgb(0_0_0/0.08)]" : "text-fg-muted hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ title, children, icon }: { title: string; children?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {icon ? <div className="mb-4 text-fg-faint [&>svg]:size-7">{icon}</div> : null}
      <p className="font-display text-xl">{title}</p>
      {children ? <div className="mt-1.5 max-w-sm text-sm text-pretty text-fg-muted">{children}</div> : null}
    </div>
  );
}
