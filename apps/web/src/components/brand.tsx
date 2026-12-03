import Link from "next/link";
import { cn } from "@/lib/cn";

/** The mark is the product's flight path in miniature: a day's arc with the sun on it. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} aria-hidden>
      {/* Two strokes instead of a gradient: a shared gradient id breaks when one copy of the logo is hidden. */}
      <path d="M4 24 Q16 0 28 24" fill="none" stroke="#3D6BFF" strokeWidth="3" strokeLinecap="round" />
      <path d="M16 12 Q22.6 12.4 28 24" fill="none" stroke="#7B5CFF" strokeWidth="3" strokeLinecap="round" />
      <line x1="2" x2="30" y1="27.5" y2="27.5" stroke="currentColor" strokeOpacity=".35" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="21.6" cy="12.4" r="4.2" fill="#FFB36B" stroke="white" strokeWidth="1.6" />
    </svg>
  );
}

export function Logo({ className, href = "/" }: { className?: string; href?: "/" | "/today" }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2.5", className)} aria-label="LifePilot home">
      <LogoMark />
      <span className="font-display text-[22px] leading-none font-medium tracking-[-0.02em]">LifePilot</span>
    </Link>
  );
}
