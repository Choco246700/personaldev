"use client";

import { DropdownMenu as M } from "radix-ui";
import { cn } from "@/lib/cn";

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;

export function MenuContent({ children, align = "end", className }: { children: React.ReactNode; align?: "start" | "end" | "center"; className?: string }) {
  return (
    <M.Portal>
      <M.Content
        align={align}
        sideOffset={6}
        className={cn(
          "veil z-50 min-w-48 rounded-[16px] p-1.5 data-[state=open]:animate-[rise_.18s_var(--ease-glide)]",
          className,
        )}
      >
        {children}
      </M.Content>
    </M.Portal>
  );
}

export function MenuItem({ children, onSelect, danger, icon }: { children: React.ReactNode; onSelect?: () => void; danger?: boolean; icon?: React.ReactNode }) {
  return (
    <M.Item
      onSelect={onSelect}
      className={cn(
        "flex h-9 cursor-default items-center gap-2.5 rounded-[10px] px-2.5 text-sm outline-none select-none data-[highlighted]:bg-well",
        danger ? "text-danger" : "text-fg",
      )}
    >
      {icon ? <span className="text-fg-faint [&>svg]:size-4">{icon}</span> : null}
      {children}
    </M.Item>
  );
}

export const MenuSeparator = () => <M.Separator className="my-1 h-px bg-line" />;
export const MenuLabel = ({ children }: { children: React.ReactNode }) => (
  <M.Label className="px-2.5 pt-1.5 pb-1 text-xs text-fg-faint">{children}</M.Label>
);
