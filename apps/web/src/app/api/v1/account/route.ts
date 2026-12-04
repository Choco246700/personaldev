import { z } from "zod";
import { clientMeta, HttpError, readBody, route } from "@/server/http";
import { audit, deleteAccount } from "@/server/services/account";

const CONFIRMATION = "delete my account";
const body = z.object({
  confirm: z.string(),
  /** In a household: delete what the user added to shared areas with the account ("take"), or leave it for the others. */
  householdItems: z.enum(["take", "leave"]).default("take"),
});

/** Permanent. The client must send the exact confirmation phrase. */
export const DELETE = route(async ({ req, user }) => {
  const { confirm, householdItems } = await readBody(req, body);
  if (confirm.trim().toLowerCase() !== CONFIRMATION) {
    throw new HttpError(422, "confirmation_required", `Type "${CONFIRMATION}" to confirm.`);
  }
  // The audit row survives with user_id nulled; no personal details are kept in it.
  await audit(user.id, "account.delete", clientMeta(req));
  await deleteAccount(user.id, householdItems);
  return { ok: true };
});
