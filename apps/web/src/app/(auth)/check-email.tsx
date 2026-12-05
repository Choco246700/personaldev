"use client";

import { MailCheck, MailQuestion } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";

/** Where confirmation links land; it handles success, expired links and reused links. */
export const CONFIRM_CALLBACK = "/email-confirmed";

export async function sendConfirmation(email: string): Promise<string | null> {
  const { error } = await authClient.sendVerificationEmail({ email, callbackURL: CONFIRM_CALLBACK });
  if (!error) return null;
  return error.status === 429 ? "That's a few emails in a row. Wait 15 minutes, then send another." : "Couldn't send the email. Try again in a moment.";
}

const CODE_LENGTH = 6;

function codeError(error: { status: number; code?: string }) {
  if (error.status === 429) return "That's a lot of tries in a row. Wait a minute, then try again.";
  if (error.code === "OTP_EXPIRED") return "That code has expired. Send a new email and use the code in it, or open the link.";
  if (error.code === "TOO_MANY_ATTEMPTS") return "That code has had too many wrong tries. Send a new email and use the code in it, or open the link.";
  return "That code doesn't match. Check it against the newest email from LifePilot.";
}

/**
 * The 6-digit code from the confirmation email, for when the email is open
 * on another device. It checks itself once all six digits are in, and takes
 * a pasted code with or without its space.
 */
export function CodeEntry({ email, onConfirmed, className }: { email: string; onConfirmed: () => void; className?: string }) {
  const id = useId();
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check(value: string) {
    if (value.length !== CODE_LENGTH || checking) return;
    setChecking(true);
    setError(null);
    const { error } = await authClient.emailOtp.verifyEmail({ email, otp: value });
    if (!error) return onConfirmed();
    setChecking(false);
    setError(codeError(error));
    setCode("");
  }

  return (
    <form
      className={cn("flex flex-col gap-2", className)}
      onSubmit={(e) => {
        e.preventDefault();
        void check(code);
      }}
    >
      <label htmlFor={id} className="text-[13px] font-medium text-fg-muted">
        Code from the email
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          value={code}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH);
            setCode(digits);
            if (error) setError(null);
            if (digits.length === CODE_LENGTH) void check(digits);
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          disabled={checking}
          className="h-12 w-full min-w-0 rounded-ctl border border-transparent bg-well px-4 font-mono text-[22px] tracking-[0.42em] text-fg tabular outline-none placeholder:text-fg-faint/50 focus:border-[color-mix(in_oklab,var(--accent)_55%,transparent)] focus:bg-pane focus:shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent)_14%,transparent)] aria-[invalid=true]:border-danger/60 disabled:opacity-60"
        />
        <Button type="submit" variant="primary" className="h-12 shrink-0" disabled={code.length !== CODE_LENGTH} loading={checking}>
          Confirm
        </Button>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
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
        {lead} We sent an email to <span className="font-medium break-all text-fg">{email}</span>. Open the link in it to finish signing in, or type its code below.
      </p>
      {/* A full page load, so the new session is read by the server. */}
      <CodeEntry email={email} onConfirmed={() => window.location.assign(CONFIRM_CALLBACK)} className="mt-6" />
      <SpamNote />
      {error ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <p aria-live="polite" className="mt-4 min-h-5 text-sm text-fg-muted">
        {state === "sent" ? "Sent. Use the code from this newest email; the links in earlier ones still work." : ""}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={resend} loading={state === "sending"}>
          Send another email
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
