import { route } from "@/server/http";
import { retryDocument } from "@/server/services/documents";

type P = { id: string };
export const POST = route<P>(async ({ user, params }) => ({ document: await retryDocument(user.id, params.id) }));
