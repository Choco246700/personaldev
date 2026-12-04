"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { CheckEmail, sendConfirmation } from "../../(auth)/check-email";

/** For a confirmation link that has expired or doesn't work: ask for the address and send a new one. */
export function NewLinkForm({ expired }: { expired: boolean }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const err = await sendConfirmation(email.trim());
    setPending(false);
    if (err) return setError(err);
    setSentTo(email.trim());
  }

  if (sentTo) {
    // The server answers the same way for any address, so this stays worded as "if".
    return <CheckEmail email={sentTo} lead="If that address has an account waiting to be confirmed, a new link is on its way." />;
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="font-display text-display">{expired ? "That link has expired" : "That link doesn’t work"}</h1>
      <p className="mt-2 text-pretty text-fg-muted">
        {expired
          ? "Confirmation links work for 24 hours. Enter your email and we’ll send a new one."
          : "It may have been copied only in part. Enter your email and we’ll send a new link."}
      </p>
      <form onSubmit={submit} className="mt-8 flex flex-col gap-4" noValidate>
        <Field label="Email">
          {(p) => <Input {...p} type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <Button type="submit" variant="primary" size="lg" loading={pending} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())}>
          Send a new link
        </Button>
      </form>
      <p className="mt-8 text-sm text-fg-muted">
        Already confirmed?{" "}
        <Link href="/sign-in" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
