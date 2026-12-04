import { route } from "@/server/http";
import { createNote, listNotes } from "@/server/services/notes";

export const GET = route(async ({ req, user }) => {
  const url = new URL(req.url);
  return { notes: await listNotes(user.id, { q: url.searchParams.get("q") ?? undefined, archived: url.searchParams.get("archived") === "1", areaId: url.searchParams.get("area") || undefined }) };
});
export const POST = route(async ({ req, user }) => ({ note: await createNote(user.id, await req.json()) }));
