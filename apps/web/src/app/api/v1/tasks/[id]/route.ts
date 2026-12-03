import { route } from "@/server/http";
import { deleteTask, getTask, updateTask } from "@/server/services/tasks";

type P = { id: string };
export const GET = route<P>(async ({ user, params }) => ({ task: await getTask(user.id, params.id) }));
export const PATCH = route<P>(async ({ req, user, params, tz }) => updateTask(user.id, params.id, await req.json(), tz));
export const DELETE = route<P>(async ({ user, params }) => {
  await deleteTask(user.id, params.id);
  return { ok: true };
});
