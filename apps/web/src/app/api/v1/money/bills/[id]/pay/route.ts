import { route } from "@/server/http";
import { payBill } from "@/server/services/money";

type P = { id: string };
/** Body (optional): { amount?, paidOn? } */
export const POST = route<P>(async ({ req, user, params, tz }) => payBill(user.id, params.id, await req.json().catch(() => ({})), tz));
