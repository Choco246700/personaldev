import { route } from "@/server/http";
import { inviteMember } from "@/server/services/household";

/** Invitations the household's owner sends. */
export const POST = route(async ({ req, user }) => inviteMember(user.id, await req.json()));
