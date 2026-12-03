import { HttpError, readQuery, route } from "@/server/http";
import { listDocuments, uploadDocument } from "@/server/services/documents";
import { documentQuery } from "@lifepilot/core/schemas";

export const GET = route(async ({ req, user }) => ({ documents: await listDocuments(user.id, readQuery(req, documentQuery)) }));

/** multipart/form-data: `file`, and optionally `category` and `title`. */
export const POST = route(async ({ req, user }) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "bad_form", "Send the file as multipart form data.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(422, "missing_file", "Choose a file to upload.");
  const str = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string) : null);
  return uploadDocument(user.id, file, { category: str("category"), title: str("title") });
});
