"use client";

import { authClient } from "./auth-client";
import { turnOffPush } from "./push";

/**
 * Signs this device out and goes to the sign-in page with a full page load,
 * so nothing from the account is left in the tab's memory (cached lists,
 * open notes) for whoever signs in next. Reminders stop coming to this
 * device as notifications too.
 */
export async function signOutHere() {
  await turnOffPush().catch(() => {});
  await authClient.signOut();
  window.location.assign("/sign-in");
}
