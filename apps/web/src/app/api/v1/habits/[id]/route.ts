import { route } from "@/server/http";
import { deleteHabit, getHabit, updateHabit } from "@/server/services/habits";

type P = { id: string };
export const GET = route<P>(async ({ user, params, tz }) => ({ habit: await getHabit(user.id, params.id, tz) }));
export const PATCH = route<P>(async ({ req, user, params, tz }) => ({ habit: await updateHabit(user.id, params.id, await req.json(), tz) }));
export const DELETE = route<P>(async ({ user, params }) => {
  await deleteHabit(user.id, params.id);
  return { ok: true };
});
