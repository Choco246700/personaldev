import { route } from "@/server/http";
import { searchAll } from "@/server/services/search";

export const GET = route(async ({ req, user }) => ({ results: await searchAll(user.id, new URL(req.url).searchParams.get("q") ?? "") }));
