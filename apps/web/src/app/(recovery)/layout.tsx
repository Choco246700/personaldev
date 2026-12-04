import { AuthShell } from "../(auth)/auth-shell";

/** Password recovery works whether or not this browser is signed in. */
export default function RecoveryLayout({ children }: { children: React.ReactNode }) {
  return <AuthShell>{children}</AuthShell>;
}
