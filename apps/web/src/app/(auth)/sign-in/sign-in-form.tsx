"use client";

import { Fingerprint } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { authClient } from "@/lib/auth-client";
import { CheckEmail, sendConfirmation } from "../check-email";

export function SignInForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"password" | "passkey" | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending("password");
    const { error } = await authClient.signIn.email({ email, password });
    if (error?.code === "EMAIL_NOT_VERIFIED") {
      // Only reached with the right password, so it's safe to say the account exists.
      const sendError = await sendConfirmation(email.trim());
      setPending(null);
      if (sendError) return setError(`Confirm your email before signing in. ${sendError}`);
      setPassword("");
      return setUnconfirmed(email.trim());
    }
    setPending(null);
    if (error) {
      setError(error.status === 429 ? "Too many attempts. Wait a minute, then try again." : "That email and password don't match an account.");
      return;
    }
    router.replace("/today");
    router.refresh();
  }

  async function passkey() {
    setError(null);
    setPending("passkey");
    const res = await authClient.signIn.passkey();
    setPending(null);
    if (res?.error) {
      setError("Passkey sign-in didn't complete. Try again, or use your password.");
      return;
    }
    router.replace("/today");
    router.refresh();
  }

  if (unconfirmed) {
    return <CheckEmail email={unconfirmed} lead="Confirm your email to start using LifePilot." back={{ label: "Back to sign in", onClick: () => setUnconfirmed(null) }} />;
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="font-display text-display">Welcome back</h1>
      <p className="mt-2 text-fg-muted">Sign in to pick up where you left off.</p>

      <form onSubmit={submit} className="mt-8 flex flex-col gap-4" noValidate>
        <Field label="Email">
          {(p) => <Input {...p} type="email" autoComplete="email webauthn" required value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label="Password">
          {(p) => <Input {...p} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <Link href={email ? `/forgot-password?email=${encodeURIComponent(email)}` as "/forgot-password" : "/forgot-password"} className="-mt-2 self-end text-[13px] text-fg-muted hover:text-fg hover:underline">
          Forgot your password?
        </Link>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <Button type="submit" variant="primary" size="lg" loading={pending === "password"} disabled={!email || !password}>
          Sign in
        </Button>
      </form>

      <div className="my-6 flex items-center gap-3 text-xs text-fg-faint">
        <span className="hairline flex-1" />
        or
        <span className="hairline flex-1" />
      </div>
      <Button variant="secondary" size="lg" className="w-full" onClick={passkey} loading={pending === "passkey"}>
        <Fingerprint className="size-[18px]" />
        Sign in with a passkey
      </Button>

      <p className="mt-8 text-sm text-fg-muted">
        New to LifePilot?{" "}
        <Link href="/sign-up" className="font-medium text-accent hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
