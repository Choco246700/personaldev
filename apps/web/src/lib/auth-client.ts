"use client";

import { passkeyClient } from "@better-auth/passkey/client";
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  plugins: [passkeyClient(), emailOTPClient()],
  // Lets a new account start in the visitor's time zone (see databaseHooks in server/auth.ts).
  fetchOptions: { headers: { "x-timezone": Intl.DateTimeFormat().resolvedOptions().timeZone } },
});
