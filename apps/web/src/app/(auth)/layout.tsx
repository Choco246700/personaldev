import { redirect } from "next/navigation";
import { getSession } from "@/server/session";
import { AuthShell } from "./auth-shell";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  if (await getSession()) redirect("/today");
  return <AuthShell>{children}</AuthShell>;
}
