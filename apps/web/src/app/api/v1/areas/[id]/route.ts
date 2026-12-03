import { route } from "@/server/http";
import { deleteArea, updateArea } from "@/server/services/areas";

type P = { id: string };
export const PATCH = route<P>(async ({ req, user, params }) => ({ area: await updateArea(user.id, params.id, await req.json()) }));
export const DELETE = route<P>(async ({ user, params }) => {
  await deleteArea(user.id, params.id);
  return { ok: true };
});
