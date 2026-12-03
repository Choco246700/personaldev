import { readBody, route } from "@/server/http";
import { deleteDocument, getDocument, updateDocument } from "@/server/services/documents";
import { documentPatch } from "@lifepilot/core/schemas";

type P = { id: string };
export const GET = route<P>(async ({ user, params }) => ({ document: await getDocument(user.id, params.id) }));
export const PATCH = route<P>(async ({ req, user, params }) => ({ document: await updateDocument(user.id, params.id, await readBody(req, documentPatch)) }));
export const DELETE = route<P>(async ({ user, params }) => {
  await deleteDocument(user.id, params.id);
  return { ok: true };
});
