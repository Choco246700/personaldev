"use client";

import { MailCheck, MailQuestion } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/** Where confirmation links land; it handles success, expired links and reused links. */
export const CONFIRM_CALLBACK = "/email-confirmed";

export async function sendConfirmation(email: string): Promise<string | null> {
  const { error } = await authClient.sendVerificationEmail({ email, callbackURL: CONFIRM_CALLBACK });
  if (!error) return null;
  return error.status === 429 ? "That's a few emails in a row. Wait 15 minutes, then send another." : "Couldn't send the email. Try again in a moment.";
}

/**
 * Mail from a new sender, such as LifePilot's own Gmail address, is often
 * filtered, so every "we sent you an email" screen says where else to look.
 */
export function SpamNote() {
  return (
    <div className="mt-5 flex gap-3 rounded-[14px] bg-well px-4 py-3.5 text-sm text-pretty">
      <MailQuestion className="mt-0.5 size-[18px] shrink-0 text-accent" />
      <p className="text-fg-muted">
        <span className="font-medium text-fg">Not in your inbox?</span> Check your Spam or Junk folder, and in Gmail the Promotions tab. If it’s there, mark it as “Not spam” so the next emails from LifePilot reach your inbox.
      </p>
    </div>
  );
}

/**
 * Shown once a confirmation link is on its way: after sign-up, or after
 * trying to sign in to an account that isn't confirmed yet.
 */
export function CheckEmail({ email, lead, back }: { email: string; lead: React.ReactNode; back?: { label: string; onClick: () => void } }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  async function resend() {
    setError(null);
    setState("sending");
    const err = await sendConfirmation(email);
    setState(err ? "idle" : "sent");
    setError(err);
  }

  return (
    <div className="w-full max-w-sm">
      <MailCheck className="size-8 text-accent" />
      <h1 className="mt-5 font-display text-display">Check your email</h1>
      <p className="mt-3 text-pretty text-fg-muted">
        {lead} We sent a confirmation link to <span className="font-medium break-all text-fg">{email}</span>. Open it to finish signing in. It works for 24 hours.
      </p>
      <SpamNote />
      {error ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <p aria-live="polite" className="mt-4 min-h-5 text-sm text-fg-muted">
        {state === "sent" ? "Sent. The newest link and any earlier ones all work." : ""}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={resend} loading={state === "sending"}>
          Send another link
        </Button>
        {back ? (
          <Button variant="ghost" onClick={back.onClick}>
            {back.label}
          </Button>
        ) : (
          <Link href="/sign-in" className="inline-flex h-10 items-center rounded-ctl px-4 text-sm font-medium text-fg-muted hover:bg-well hover:text-fg">
            Back to sign in
          </Link>
        )}
      </div>
    </div>
  );
}
