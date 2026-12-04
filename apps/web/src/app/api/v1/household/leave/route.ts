import { route } from "@/server/http";
import { leaveHousehold } from "@/server/services/household";

export const POST = route(async ({ user }) => leaveHousehold(user.id));
