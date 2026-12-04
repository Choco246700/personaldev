import { route } from "@/server/http";
import { checkIn, uncheck } from "@/server/services/habits";

type P = { id: string };
/** Body: { day: "YYYY-MM-DD" } */
export const POST = route<P>(async ({ req, user, params, tz }) => ({ habit: await checkIn(user.id, params.id, await req.json(), tz) }));
export const DELETE = route<P>(async ({ req, user, params, tz }) => ({ habit: await uncheck(user.id, params.id, await req.json(), tz) }));
