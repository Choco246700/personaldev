import { cn } from "@/lib/cn";

const HUES = ["#3D6BFF", "#7B5CFF", "#2FA37A", "#E0A33B", "#E5484D", "#0EA5B7", "#D946A8", "#64748B"];

/** A steady colour per person, from their name. */
export function personColor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return HUES[h % HUES.length]!;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

/** A person's initials in their colour. Decorative: put the name in text nearby. */
export function Avatar({ name, size = 32, className }: { name: string; size?: number; className?: string }) {
  const c = personColor(name);
  return (
    <span
      aria-hidden
      className={cn("inline-grid shrink-0 place-items-center rounded-full font-semibold tracking-tight text-white select-none", className)}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.38),
        background: `radial-gradient(circle at 30% 25%, color-mix(in oklab, ${c} 70%, white), ${c} 70%)`,
        boxShadow: `0 0 0 2px var(--pane), 0 4px 12px -6px ${c}`,
      }}
    >
      {initials(name)}
    </span>
  );
}
