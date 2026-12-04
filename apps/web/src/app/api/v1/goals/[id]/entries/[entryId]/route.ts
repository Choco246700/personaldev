import { route } from "@/server/http";
import { deleteEntry } from "@/server/services/goals";

type P = { id: string; entryId: string };
export const DELETE = route<P>(async ({ user, params, tz }) => ({ goal: await deleteEntry(user.id, params.id, params.entryId, tz) }));
