import type { Metadata } from "next";
import { requireUser } from "@/server/session";
import { TodayView } from "./today-view";

export const metadata: Metadata = { title: "Today" };

export default async function TodayPage() {
  const user = await requireUser();
  return <TodayView firstName={user.name.split(" ")[0] ?? user.name} />;
}
