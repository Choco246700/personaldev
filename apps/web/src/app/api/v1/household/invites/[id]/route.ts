import { route } from "@/server/http";
import { cancelInvite } from "@/server/services/household";

export const DELETE = route<{ id: string }>(async ({ user, params }) => cancelInvite(user.id, params.id));
