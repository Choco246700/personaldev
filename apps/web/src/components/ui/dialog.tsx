"use client";

import { Dialog as D } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
  hideTitle,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  hideTitle?: boolean;
}) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-[rgb(8_12_32/0.32)] backdrop-blur-[2px] data-[state=open]:animate-[rise_.2s_var(--ease-glide)]" />
      <D.Content
        className={cn(
          "veil fixed top-[12vh] left-1/2 z-50 w-[min(560px,calc(100vw-24px))] -translate-x-1/2 p-6 outline-none data-[state=open]:animate-[rise_.28s_var(--ease-glide)]",
          className,
        )}
      >
        <div className={cn("mb-5 flex items-start justify-between gap-4", hideTitle && "sr-only")}>
          <div>
            <D.Title className="font-display text-2xl leading-tight tracking-tight">{title}</D.Title>
            {description ? <D.Description className="mt-1 text-sm text-fg-muted">{description}</D.Description> : null}
          </div>
          <D.Close className="-mt-1 -mr-2 grid size-9 place-items-center rounded-full text-fg-faint hover:bg-well hover:text-fg" aria-label="Close">
            <X className="size-4" />
          </D.Close>
        </div>
        {hideTitle && !description ? <D.Description className="sr-only">{title}</D.Description> : null}
        {children}
      </D.Content>
    </D.Portal>
  );
}

/** A panel that slides in from the right edge: used for detail views. */
export function Sheet({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-[rgb(8_12_32/0.18)] md:bg-transparent" />
        <D.Content
          className="veil [background:var(--sheet)]! fixed inset-y-2 right-2 z-50 flex w-[min(480px,calc(100vw-16px))] flex-col overflow-hidden outline-none data-[state=open]:animate-[sheet-in_.32s_var(--ease-glide)]"
          aria-describedby={undefined}
        >
          <D.Title className="sr-only">{title}</D.Title>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
