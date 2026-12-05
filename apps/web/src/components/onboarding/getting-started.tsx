"use client";

import { ArrowRight, Check, X } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { toast } from "sonner";
import { useUI } from "@/components/shell/ui-context";
import { cn } from "@/lib/cn";
import { useGettingStarted, usePreferences, useUpdatePreferences } from "@/lib/queries";

/**
 * First steps for a new account, on Today. Each one ticks itself off when the
 * person has done it (see server/services/getting-started.ts); the list goes
 * away once they all have, or when it's hidden. Settings can bring it back.
 */
export function GettingStarted() {
  const { data: prefs } = usePreferences();
  const show = prefs !== undefined && !prefs.hideGettingStarted;
  const { data: done } = useGettingStarted(show);
  const { setTourOpen, openCapture } = useUI();
  const savePrefs = useUpdatePreferences();
  if (!show || !done) return null;

  const steps: { key: string; done: boolean; title: string; hint: string; href?: Route; onClick?: () => void }[] = [
    { key: "tour", done: prefs.tourSeen, title: "Take the tour", hint: "A one-minute look at the parts worth knowing.", onClick: () => setTourOpen(true) },
    { key: "task", done: done.task, title: "Capture your first task", hint: "Try “Call the bank tomorrow 10am”.", onClick: () => openCapture() },
    {
      key: "checklist",
      done: done.checklist,
      title: "Start a daily checklist",
      hint: "Small things you mean to do every day.",
      onClick: () => {
        const input = document.getElementById("checklist-add");
        input?.scrollIntoView({ block: "center", behavior: "smooth" });
        input?.focus({ preventScroll: true });
      },
    },
    { key: "email", done: done.email, title: "Confirm your email", hint: "So reminders and sign-in links can reach you.", href: "/settings#notifications" },
    { key: "document", done: done.document, title: "Add a document", hint: "An ID, a lease or a bill. LifePilot finds its dates.", href: "/documents" },
    { key: "passkey", done: done.passkey, title: "Add a passkey", hint: "Sign in with your face, fingerprint or screen lock.", href: "/settings#security" },
  ];
  const count = steps.filter((s) => s.done).length;
  if (count === steps.length) return null;

  const hide = () => {
    savePrefs.mutate({ hideGettingStarted: true });
    toast("Getting started is hidden", {
      description: "Bring it back any time from Settings, under Help.",
      action: { label: "Undo", onClick: () => savePrefs.mutate({ hideGettingStarted: false }) },
    });
  };

  return (
    <section className="veil p-3 sm:p-4" aria-labelledby="getting-started">
      <div className="flex items-start gap-3 px-3 pt-1">
        <div className="min-w-0 flex-1">
          <h2 id="getting-started" className="text-[15px] font-semibold">
            Getting started
          </h2>
          <p className="mt-0.5 text-[13px] text-fg-muted">
            {count} of {steps.length} done. Each one ticks itself off when you’ve done it.
          </p>
        </div>
        <button
          type="button"
          onClick={hide}
          aria-label="Hide getting started"
          title="Hide"
          className="-mt-1 -mr-1 grid size-8 shrink-0 place-items-center rounded-lg text-fg-faint transition-colors hover:bg-well hover:text-fg"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="mx-3 mt-3 h-1 overflow-hidden rounded-full bg-well" role="progressbar" aria-label="Getting started" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={count}>
        <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(count / steps.length) * 100}%` }} />
      </div>
      <ul className="mt-2 grid grid-cols-1 gap-x-2 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s) => {
          const inner = (
            <>
              <span
                className={cn(
                  "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
                  s.done ? "border-accent bg-accent text-accent-fg" : "border-line-strong text-transparent",
                )}
                aria-hidden
              >
                <Check className="size-3" strokeWidth={3} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block text-[14.5px]", s.done ? "text-fg-faint line-through decoration-fg-faint/60" : "font-medium")}>{s.title}</span>
                <span className="block text-[13px] text-pretty text-fg-muted">{s.done ? "Done" : s.hint}</span>
              </span>
              {s.done ? null : <ArrowRight className="mt-1 size-4 shrink-0 text-fg-faint transition-transform group-hover:translate-x-0.5 group-hover:text-fg" aria-hidden />}
            </>
          );
          const cls = "group flex w-full items-start gap-3 rounded-[12px] px-3 py-2.5 text-left transition-colors";
          return (
            <li key={s.key}>
              {s.done ? (
                <div className={cls}>
                  {inner}
                  <span className="sr-only">(done)</span>
                </div>
              ) : s.href ? (
                <Link href={s.href} className={cn(cls, "hover:bg-well")}>
                  {inner}
                </Link>
              ) : (
                <button type="button" onClick={s.onClick} className={cn(cls, "hover:bg-well")}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
