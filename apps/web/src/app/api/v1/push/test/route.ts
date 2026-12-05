import { z } from "zod";
import { HttpError, readBody, route } from "@/server/http";
import { sendPush } from "@/server/services/push";

/** Sends a test notification to the device asking, so people can see what reminders will look like. */
export const POST = route(async ({ req, user }) => {
  const { endpoint } = await readBody(req, z.object({ endpoint: z.string().max(2000) }));
  const { sent } = await sendPush(
    user.id,
    { title: "LifePilot reminders are on", body: "This is how a reminder will look on this device.", tag: "test", url: "/settings#notifications" },
    { endpoint },
  );
  if (!sent) throw new HttpError(409, "not_sent", "This device isn't set up for notifications any more. Turn them off and on again.");
  return { ok: true };
});
