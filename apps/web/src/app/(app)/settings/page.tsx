import type { Metadata } from "next";
import { requireUser } from "@/server/session";
import { SettingsView } from "./settings-view";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  return <SettingsView user={{ name: user.name, email: user.email, emailVerified: user.emailVerified }} />;
}
