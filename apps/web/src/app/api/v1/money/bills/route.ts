import { route } from "@/server/http";
import { createBill, listBills } from "@/server/services/money";

export const GET = route(async ({ req, user }) => ({ bills: await listBills(user.id, { closed: new URL(req.url).searchParams.get("closed") === "1" }) }));
export const POST = route(async ({ req, user, tz }) => ({ bill: await createBill(user.id, await req.json(), tz) }));
