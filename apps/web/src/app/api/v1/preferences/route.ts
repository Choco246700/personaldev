import { route } from "@/server/http";
import { getPreferences, updatePreferences } from "@/server/services/preferences";

export const GET = route(async ({ user }) => ({ preferences: await getPreferences(user.id) }));
export const PATCH = route(async ({ req, user }) => ({ preferences: await updatePreferences(user.id, await req.json()) }));
