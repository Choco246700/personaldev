import { route } from "@/server/http";
import { deleteBill, updateBill } from "@/server/services/money";

type P = { id: string };
export const PATCH = route<P>(async ({ req, user, params, tz }) => ({ bill: await updateBill(user.id, params.id, await req.json(), tz) }));
export const DELETE = route<P>(async ({ user, params }) => {
  await deleteBill(user.id, params.id);
  return { ok: true };
});
