import type { Metadata } from "next";
import { AuthShell } from "../(auth)/auth-shell";

// Links from emails, useful to no one arriving from a search.
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Password recovery works whether or not this browser is signed in. */
export default function RecoveryLayout({ children }: { children: React.ReactNode }) {
  return <AuthShell>{children}</AuthShell>;
}
