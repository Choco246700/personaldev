import { currencyCode, monthString } from "@lifepilot/core/money";
import { route } from "@/server/http";
import { moneySummary } from "@/server/services/money";

export const GET = route(async ({ req, user, tz }) => {
  const url = new URL(req.url);
  const month = monthString.parse(url.searchParams.get("month") ?? new Date().toISOString().slice(0, 7));
  const c = url.searchParams.get("currency");
  return { summary: await moneySummary(user.id, month, tz, c ? currencyCode.parse(c) : undefined) };
});
