import { route } from "@/server/http";
import { removeDevice } from "@/server/services/push";

/** Stops push to one of the account's devices, from any other. */
export const DELETE = route<{ id: string }>(async ({ user, params }) => {
  await removeDevice(user.id, params.id);
  return { ok: true };
});
