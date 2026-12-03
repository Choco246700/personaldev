import { route } from "@/server/http";
import { deleteNote, updateNote } from "@/server/services/notes";

type P = { id: string };
export const PATCH = route<P>(async ({ req, user, params }) => ({ note: await updateNote(user.id, params.id, await req.json()) }));
export const DELETE = route<P>(async ({ user, params }) => {
  await deleteNote(user.id, params.id);
  return { ok: true };
});
