import { route } from "@/server/http";
import { createDocumentReminders } from "@/server/services/documents";

type P = { id: string };
export const POST = route<P>(async ({ req, user, params, tz }) => createDocumentReminders(user.id, params.id, await req.json(), tz));
