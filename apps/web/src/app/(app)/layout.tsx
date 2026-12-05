import type { Metadata } from "next";
import { AppShell } from "@/components/shell/app-shell";
import { requireUser } from "@/server/session";

/** Personal pages behind sign-in: never in search results. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return <AppShell user={{ name: user.name, email: user.email }}>{children}</AppShell>;
}
