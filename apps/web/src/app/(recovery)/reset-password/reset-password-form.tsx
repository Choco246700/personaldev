"use client";

import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { authClient } from "@/lib/auth-client";

const MIN = 10;

export function ResetPasswordForm() {
  const params = useSearchParams();
  const token = params.get("token");
  const linkError = params.get("error");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  if (!token || linkError) {
    return (
      <div className="w-full max-w-sm">
        <h1 className="font-display text-display">This link has expired</h1>
        <p className="mt-3 text-pretty text-fg-muted">Reset links work once, for one hour. Ask for a new one and use the most recent email.</p>
        <Link href="/forgot-password" className="mt-8 inline-flex h-12 items-center rounded-[14px] bg-accent px-6 text-[15px] font-medium text-accent-fg">
          Send a new link
        </Link>
      </div>
    );
  }

  if (done) {
    return (
      <div className="w-full max-w-sm">
        <CircleCheck className="size-8 text-ok" />
        <h1 className="mt-5 font-display text-display">Password changed</h1>
        <p className="mt-3 text-pretty text-fg-muted">For safety, every device that was signed in has been signed out. Sign in with your new password.</p>
        <Link href="/sign-in" className="mt-8 inline-flex h-12 items-center rounded-[14px] bg-accent px-6 text-[15px] font-medium text-accent-fg">
          Sign in
        </Link>
      </div>
    );
  }

  const tooShort = password.length > 0 && password.length < MIN;
  const mismatch = confirm.length > 0 && confirm !== password;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < MIN || password !== confirm) return;
    setError(null);
    setPending(true);
    const { error } = await authClient.resetPassword({ newPassword: password, token: token! });
    setPending(false);
    if (error) {
      setError(
        error.status === 429
          ? "Too many attempts. Wait a minute, then try again."
          : error.code === "INVALID_TOKEN"
            ? "This link has expired or was already used. Ask for a new one."
            : (error.message ?? "That didn't work. Try again."),
      );
      return;
    }
    setDone(true);
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="font-display text-display">Choose a new password</h1>
      <p className="mt-2 text-pretty text-fg-muted">At least {MIN} characters. A short sentence is easier to remember than symbols.</p>
      <form onSubmit={submit} className="mt-8 flex flex-col gap-4" noValidate>
        <Field label="New password" error={tooShort ? `Use at least ${MIN} characters.` : undefined}>
          {(p) => <Input {...p} type="password" autoComplete="new-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <Field label="Type it again" error={mismatch ? "These don't match yet." : undefined}>
          {(p) => <Input {...p} type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
        </Field>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}{" "}
            {error.includes("new one") ? (
              <Link href="/forgot-password" className="font-medium underline">
                Send a new link
              </Link>
            ) : null}
          </p>
        ) : null}
        <Button type="submit" variant="primary" size="lg" loading={pending} disabled={password.length < MIN || password !== confirm}>
          Save new password
        </Button>
      </form>
    </div>
  );
}
