"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { authClient } from "@/lib/auth-client";
import { CheckEmail, CONFIRM_CALLBACK } from "../check-email";

export function SignUpForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const tooShort = password.length > 0 && password.length < 10;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 10) return setError("Use at least 10 characters for your password.");
    setError(null);
    setPending(true);
    // The account's time zone travels in a header (see lib/auth-client.ts).
    const { error } = await authClient.signUp.email({ name: name.trim(), email: email.trim(), password, callbackURL: CONFIRM_CALLBACK });
    setPending(false);
    if (error) {
      setError(
        error.status === 429
            ? "Too many attempts. Wait a minute, then try again."
            : (error.message ?? "Couldn't create the account."),
      );
      return;
    }
    // The same answer whether or not the address already has an account; if it
    // does, its owner gets an email saying so instead.
    setPassword("");
    setSentTo(email.trim());
  }

  if (sentTo) {
    return <CheckEmail email={sentTo} lead="Your account is almost ready." back={{ label: "Use a different email", onClick: () => setSentTo(null) }} />;
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="font-display text-display">Create your account</h1>
      <p className="mt-2 text-fg-muted">It takes a minute. You can add a passkey afterwards.</p>

      <form onSubmit={submit} className="mt-8 flex flex-col gap-4" noValidate>
        <Field label="Your name">
          {(p) => <Input {...p} autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Email">
          {(p) => <Input {...p} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label="Password" hint="At least 10 characters" error={tooShort ? `${10 - password.length} more characters` : undefined}>
          {(p) => <Input {...p} type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <Button type="submit" variant="primary" size="lg" loading={pending} disabled={!name.trim() || !email.trim() || password.length < 10}>
          Create account
        </Button>
      </form>

      <p className="mt-8 text-sm text-fg-muted">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
