import { route } from "@/server/http";
import { createReminder, listReminders } from "@/server/services/reminders";

export const GET = route(async ({ user }) => listReminders(user.id));
export const POST = route(async ({ req, user }) => ({ reminder: await createReminder(user.id, await req.json()) }));
