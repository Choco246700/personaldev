import { route } from "@/server/http";
import { actOnReminder, deleteReminder } from "@/server/services/reminders";

type P = { id: string };
/** Body: { action: "snooze" | "reschedule" | "dismiss" | "done", ... } */
export const POST = route<P>(async ({ req, user, params, tz }) => ({ reminder: await actOnReminder(user.id, params.id, await req.json(), tz) }));
export const DELETE = route<P>(async ({ user, params }) => {
  await deleteReminder(user.id, params.id);
  return { ok: true };
});
