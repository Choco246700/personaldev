"use client";

import { categoryLabel, formatMoney } from "@lifepilot/core/money";
import {
  Banknote,
  BookOpen,
  Briefcase,
  Bus,
  Gift,
  HeartPulse,
  Home,
  PartyPopper,
  PiggyBank,
  Plug,
  Receipt,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Users,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/cn";

const ICONS: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  food: UtensilsCrossed,
  transport: Bus,
  housing: Home,
  utilities: Plug,
  health: HeartPulse,
  education: BookOpen,
  shopping: ShoppingBag,
  family: Users,
  fun: PartyPopper,
  fees: Receipt,
  savings: PiggyBank,
  other: Sparkles,
  salary: Banknote,
  business: Briefcase,
  gift_in: Gift,
  refund: RotateCcw,
  income_other: Wallet,
};

export function CategoryIcon({ category, income, className }: { category: string; income?: boolean; className?: string }) {
  const Icon = ICONS[category] ?? Sparkles;
  return (
    <span
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full",
        income ? "bg-ok/14 text-ok" : "bg-well text-fg-muted",
        className,
      )}
      aria-hidden
    >
      <Icon className="size-4" strokeWidth={1.8} />
    </span>
  );
}

/** Money in the reader's locale. */
export const money = (minor: number, currency: string, opts: { signed?: boolean; compact?: boolean } = {}) => formatMoney(minor, currency, opts);

export { categoryLabel };
