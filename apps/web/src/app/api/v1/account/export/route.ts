import { clientMeta, route } from "@/server/http";
import { audit, exportArchive } from "@/server/services/account";

/** Everything the user has stored, as a zip: a JSON file plus their original documents. */
export const GET = route(async ({ req, user }) => {
  const zip = await exportArchive(user.id);
  await audit(user.id, "account.export", clientMeta(req));
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(zip as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="lifepilot-export-${stamp}.zip"`,
      "Cache-Control": "no-store",
    },
  });
});
