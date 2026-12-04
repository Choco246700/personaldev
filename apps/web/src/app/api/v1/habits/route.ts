import { route } from "@/server/http";
import { createHabit, listHabits } from "@/server/services/habits";

export const GET = route(async ({ req, user, tz }) => ({
  habits: await listHabits(user.id, tz, { archived: new URL(req.url).searchParams.get("archived") === "1" }),
}));
export const POST = route(async ({ req, user, tz }) => ({ habit: await createHabit(user.id, await req.json(), tz) }));
