import { rangeQuery } from "@lifepilot/core/schemas";
import { readQuery, route } from "@/server/http";
import { createEvent, listOccurrences } from "@/server/services/events";

export const GET = route(async ({ req, user, tz }) => {
  const { from, to } = readQuery(req, rangeQuery);
  return { events: await listOccurrences(user.id, new Date(from), new Date(to), tz) };
});
export const POST = route(async ({ req, user }) => ({ event: await createEvent(user.id, await req.json()) }));
