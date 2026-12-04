import { route } from "@/server/http";
import { acceptInvite, declineInvite } from "@/server/services/household";

/** Invitations addressed to the signed-in user: POST accepts, DELETE declines. */
export const POST = route<{ id: string }>(async ({ user, params }) => acceptInvite(user.id, params.id));
export const DELETE = route<{ id: string }>(async ({ user, params }) => declineInvite(user.id, params.id));
