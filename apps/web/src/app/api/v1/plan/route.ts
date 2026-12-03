import { route } from "@/server/http";
import { acceptPlan, proposePlan } from "@/server/services/plan";

/** A proposed plan for today. Read-only: nothing changes until POST. */
export const GET = route(async ({ user, tz }) => ({ plan: await proposePlan(user.id, tz) }));
/** Accept (possibly edited) blocks: creates focus blocks on the calendar. */
export const POST = route(async ({ req, user }) => acceptPlan(user.id, await req.json()));
