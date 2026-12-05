"use client";

import { authClient } from "./auth-client";

/**
 * Signs this device out and goes to the sign-in page with a full page load,
 * so nothing from the account is left in the tab's memory (cached lists,
 * open notes) for whoever signs in next.
 */
export async function signOutHere() {
  await authClient.signOut();
  window.location.assign("/sign-in");
}
