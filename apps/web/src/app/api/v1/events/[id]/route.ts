import { route } from "@/server/http";
import { deleteEvent, getEvent, updateEvent } from "@/server/services/events";

type P = { id: string };
export const GET = route<P>(async ({ user, params }) => ({ event: await getEvent(user.id, params.id) }));
export const PATCH = route<P>(async ({ req, user, params }) => ({ event: await updateEvent(user.id, params.id, await req.json()) }));
export const DELETE = route<P>(async ({ user, params }) => {
  await deleteEvent(user.id, params.id);
  return { ok: true };
});
