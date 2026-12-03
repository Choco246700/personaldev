import { route } from "@/server/http";
import { createArea, listAreas } from "@/server/services/areas";

export const GET = route(async ({ user }) => ({ areas: await listAreas(user.id) }));
export const POST = route(async ({ req, user }) => ({ area: await createArea(user.id, await req.json()) }));
