import { route } from "@/server/http";
import { addEntry } from "@/server/services/goals";

type P = { id: string };
/** Body: { value: number, note?: string } — where a measurable goal stands now. */
export const POST = route<P>(async ({ req, user, params, tz }) => ({ goal: await addEntry(user.id, params.id, await req.json(), tz) }));
