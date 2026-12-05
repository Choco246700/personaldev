import { route } from "@/server/http";
import { gettingStarted } from "@/server/services/getting-started";

export const GET = route(async ({ user }) => ({ steps: await gettingStarted(user.id) }));
