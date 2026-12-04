import { route } from "@/server/http";
import { createGoal, listGoals } from "@/server/services/goals";

const STATUSES = new Set(["active", "done", "dropped", "all"] as const);

export const GET = route(async ({ req, user, tz }) => {
  const s = new URL(req.url).searchParams.get("status") ?? "active";
  const status = STATUSES.has(s as never) ? (s as "active" | "done" | "dropped" | "all") : "active";
  return { goals: await listGoals(user.id, tz, { status }) };
});
export const POST = route(async ({ req, user, tz }) => ({ goal: await createGoal(user.id, await req.json(), tz) }));
