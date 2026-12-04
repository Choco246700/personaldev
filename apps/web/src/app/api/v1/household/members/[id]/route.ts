import { route } from "@/server/http";
import { removeMember } from "@/server/services/household";

export const DELETE = route<{ id: string }>(async ({ user, params }) => removeMember(user.id, params.id));
