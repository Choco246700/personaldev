import { route } from "@/server/http";
import { listBudgets, setBudget } from "@/server/services/money";

export const GET = route(async ({ user }) => ({ budgets: await listBudgets(user.id) }));
/** Body: { category, amount: number | null, currency? } — null removes the limit. */
export const PUT = route(async ({ req, user }) => ({ budget: await setBudget(user.id, await req.json()) }));
