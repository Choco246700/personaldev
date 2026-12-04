import { route } from "@/server/http";
import { deleteTransaction, updateTransaction } from "@/server/services/money";

type P = { id: string };
export const PATCH = route<P>(async ({ req, user, params }) => ({ transaction: await updateTransaction(user.id, params.id, await req.json()) }));
export const DELETE = route<P>(async ({ user, params }) => {
  await deleteTransaction(user.id, params.id);
  return { ok: true };
});
