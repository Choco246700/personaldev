import { HttpError, route } from "@/server/http";
import { rereadDocument } from "@/server/services/documents";

type P = { id: string };

/** Read again, optionally with `{ "languages": ["fra", "eng"] }`. An empty body is fine. */
export const POST = route<P>(async ({ req, user, params }) => {
  const raw = await req.text();
  let body: unknown = {};
  if (raw.trim()) {
    try {
      body = JSON.parse(raw);
    } catch {
      throw new HttpError(400, "bad_json", "The request body isn't valid JSON.");
    }
  }
  return { document: await rereadDocument(user.id, params.id, body) };
});
