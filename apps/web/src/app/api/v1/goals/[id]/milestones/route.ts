import { route } from "@/server/http";
import { addMilestone } from "@/server/services/goals";

type P = { id: string };
export const POST = route<P>(async ({ req, user, params, tz }) => ({ goal: await addMilestone(user.id, params.id, await req.json(), tz) }));
