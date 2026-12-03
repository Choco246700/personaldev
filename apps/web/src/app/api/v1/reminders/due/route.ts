import { route } from "@/server/http";
import { fireDueReminders } from "@/server/services/reminders";

/** Fires reminders that are due and returns them for delivery. */
export const POST = route(async ({ user, tz }) => ({ fired: await fireDueReminders(user.id, tz) }));
