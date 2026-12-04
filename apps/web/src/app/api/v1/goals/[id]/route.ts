import { route } from "@/server/http";
import { deleteGoal, getGoal, updateGoal } from "@/server/services/goals";

type P = { id: string };
export const GET = route<P>(async ({ user, params, tz }) => ({ goal: await getGoal(user.id, params.id, tz) }));
export const PATCH = route<P>(async ({ req, user, params, tz }) => ({ goal: await updateGoal(user.id, params.id, await req.json(), tz) }));
export const DELETE = route<P>(async ({ user, params }) => {
  await deleteGoal(user.id, params.id);
  return { ok: true };
});
