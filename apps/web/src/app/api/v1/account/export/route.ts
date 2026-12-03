import { clientMeta, route } from "@/server/http";
import { audit, exportAccount } from "@/server/services/account";

export const GET = route(async ({ req, user }) => {
  const data = await exportAccount(user.id);
  await audit(user.id, "account.export", clientMeta(req));
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="lifepilot-export-${stamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
});
