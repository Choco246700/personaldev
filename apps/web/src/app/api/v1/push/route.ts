import { z } from "zod";
import { clientMeta, readBody, route } from "@/server/http";
import { listDevices, pushKeys, pushSubscriptionInput, subscribe, unsubscribe } from "@/server/services/push";

/** Whether push is set up here (the key browsers subscribe with), and the account's devices that have it on. */
export const GET = route(async ({ user }) => ({ publicKey: pushKeys()?.publicKey ?? null, devices: await listDevices(user.id) }));

/** Turns push on for the device sending this. */
export const POST = route(async ({ req, user }) => {
  await subscribe(user.id, await readBody(req, pushSubscriptionInput), clientMeta(req).userAgent);
  return { ok: true };
});

/** Turns push off for the device sending this. */
export const DELETE = route(async ({ req, user }) => {
  const { endpoint } = await readBody(req, z.object({ endpoint: z.string().max(2000) }));
  await unsubscribe(user.id, endpoint);
  return { ok: true };
});
