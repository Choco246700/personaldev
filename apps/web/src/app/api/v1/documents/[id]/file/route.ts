import { route } from "@/server/http";
import { readDocumentFile } from "@/server/services/documents";

type P = { id: string };

/**
 * The decrypted file. `?preview=1` returns the small preview image instead,
 * `?download=1` asks the browser to save rather than display it.
 */
export const GET = route<P>(async ({ req, user, params }) => {
  const url = new URL(req.url);
  const preview = url.searchParams.has("preview");
  const file = await readDocumentFile(user.id, params.id, preview ? "thumb" : "original");
  const disposition = url.searchParams.has("download") ? "attachment" : "inline";
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mimeType === "text/plain" ? "text/plain; charset=utf-8" : file.mimeType,
      "Content-Length": String(file.bytes.length),
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      // Previews are small and shown in grids: let this browser keep them briefly. Originals are never cached.
      "Cache-Control": preview ? "private, max-age=600" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // Uploads are checked to be PDF, image or plain text, so nothing here is HTML. Images and
      // text are also sandboxed; Chrome's PDF viewer refuses to run in a sandbox, so PDFs aren't.
      ...(file.mimeType === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
});
