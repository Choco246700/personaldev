"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { authClient } from "@/lib/auth-client";
import { SpamNote } from "../../(auth)/check-email";

export function ForgotPasswordForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const { error } = await authClient.requestPasswordReset({ email: email.trim(), redirectTo: "/reset-password" });
    setPending(false);
    if (error) {
      setError(error.status === 429 ? "That's a few requests in a row. Wait 15 minutes, then try again." : "Something went wrong on our side. Try again.");
      return;
    }
    setSentTo(email.trim());
  }

  if (sentTo) {
    return (
      <div className="w-full max-w-sm">
        <MailCheck className="size-8 text-accent" />
        <h1 className="mt-5 font-display text-display">Check your email</h1>
        <p className="mt-3 text-pretty text-fg-muted">
          If there’s a LifePilot account for <span className="font-medium text-fg">{sentTo}</span>, a link to choose a new password is on its way. It works for one hour.
        </p>
        <SpamNote />
        <p className="mt-4 text-sm text-pretty text-fg-faint">Still nothing after a few minutes? Check the address and send it again.</p>
        <div className="mt-8 flex gap-2">
          <Button variant="secondary" onClick={() => setSentTo(null)}>
            Send again
          </Button>
          <Link href="/sign-in" className="inline-flex h-10 items-center rounded-ctl px-4 text-sm font-medium text-fg-muted hover:bg-well hover:text-fg">
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="font-display text-display">Forgot your password?</h1>
      <p className="mt-2 text-pretty text-fg-muted">Enter the email you signed up with and we’ll send you a link to choose a new one.</p>
      <form onSubmit={submit} className="mt-8 flex flex-col gap-4" noValidate>
        <Field label="Email">
          {(p) => <Input {...p} type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <Button type="submit" variant="primary" size="lg" loading={pending} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())}>
          Send reset link
        </Button>
      </form>
      <p className="mt-8 text-sm text-fg-muted">
        Remembered it?{" "}
        <Link href="/sign-in" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
