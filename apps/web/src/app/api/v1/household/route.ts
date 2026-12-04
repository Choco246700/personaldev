import { route } from "@/server/http";
import { createHousehold, getHousehold, renameHousehold } from "@/server/services/household";

export const GET = route(async ({ user }) => getHousehold(user.id));
export const POST = route(async ({ req, user }) => createHousehold(user.id, await req.json()));
export const PATCH = route(async ({ req, user }) => renameHousehold(user.id, await req.json()));
