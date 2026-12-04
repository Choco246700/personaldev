import { route } from "@/server/http";
import { deleteMilestone, updateMilestone } from "@/server/services/goals";

type P = { id: string; milestoneId: string };
export const PATCH = route<P>(async ({ req, user, params, tz }) => ({
  goal: await updateMilestone(user.id, params.id, params.milestoneId, await req.json(), tz),
}));
export const DELETE = route<P>(async ({ user, params, tz }) => ({ goal: await deleteMilestone(user.id, params.id, params.milestoneId, tz) }));
