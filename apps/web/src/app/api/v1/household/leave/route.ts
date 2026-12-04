import { route } from "@/server/http";
import { leaveHousehold } from "@/server/services/household";

/** Body: `{ items: "take" | "leave" }`, what happens to what the user added to shared areas. Defaults to taking it. */
export const POST = route(async ({ req, user }) => leaveHousehold(user.id, await req.json().catch(() => ({}))));
