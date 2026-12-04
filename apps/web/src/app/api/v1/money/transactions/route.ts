import { monthString } from "@lifepilot/core/money";
import { route } from "@/server/http";
import { createTransaction, listTransactions } from "@/server/services/money";

export const GET = route(async ({ req, user }) => {
  const url = new URL(req.url);
  const month = monthString.parse(url.searchParams.get("month") ?? new Date().toISOString().slice(0, 7));
  return {
    transactions: await listTransactions(user.id, {
      month,
      q: url.searchParams.get("q") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
    }),
  };
});
export const POST = route(async ({ req, user }) => ({ transaction: await createTransaction(user.id, await req.json()) }));
