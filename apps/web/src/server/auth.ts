import "server-only";
import { passkey } from "@better-auth/passkey";
import { DEFAULT_PREFERENCES } from "@lifepilot/core/schemas";
import { isValidTimeZone } from "@lifepilot/core/time";
import { areas, preferences, schema } from "@lifepilot/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { db } from "./db";
import { enqueueEmail, queuedRecently } from "./email/outbox";
import { accountExistsEmail, passwordResetEmail, verifyEmail } from "./email/templates";

const appUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

const STARTER_AREAS = [
  { name: "Personal", color: "#7B5CFF" },
  { name: "Work & study", color: "#3D6BFF" },
  { name: "Health", color: "#2FA37A" },
  { name: "Home & money", color: "#E0A33B" },
];

export const auth = betterAuth({
  appName: "LifePilot",
  baseURL: appUrl,
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    // A new account can't be used until its email is confirmed: sign-up returns
    // no session, and signing in before confirming is refused (the form then sends a fresh link).
    requireEmailVerification: true,
    // Queued, not sent inline: the response takes the same time whether or not the account exists.
    sendResetPassword: async ({ user, url }) => {
      await enqueueEmail({ ...passwordResetEmail({ name: user.name, url }), to: user.email, kind: "password_reset", userId: user.id });
    },
    resetPasswordTokenExpiresIn: 60 * 60,
    // A reset signs out every device, in case the old password was known to someone else.
    revokeSessionsOnPasswordReset: true,
    // Sign-up answers the same way whether or not the address is taken, so the
    // form can't be used to find out who has an account. The owner is told instead.
    onExistingUserSignUp: async ({ user }) => {
      if (await queuedRecently(user.id, "account_exists", 60 * 60)) return;
      const email = encodeURIComponent(user.email);
      await enqueueEmail({
        ...accountExistsEmail({ name: user.name, signInUrl: `${appUrl}/sign-in`, resetUrl: `${appUrl}/forgot-password?email=${email}` }),
        to: user.email,
        kind: "account_exists",
        userId: user.id,
      });
    },
  },
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      // Links stay valid until they expire, so a second one a moment later adds nothing.
      if (await queuedRecently(user.id, "verify_email", 60)) return;
      await enqueueEmail({ ...verifyEmail({ name: user.name, url }), to: user.email, kind: "verify_email", userId: user.id });
    },
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60 * 24,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    // Checked against the database on every request, so a session revoked by a
    // password reset or "sign out other devices" ends at once rather than minutes later.
    cookieCache: { enabled: false },
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customRules: {
      "/sign-in/email": { window: 60, max: 8 },
      "/sign-up/email": { window: 60, max: 5 },
      "/request-password-reset": { window: 60 * 15, max: 3 },
      "/send-verification-email": { window: 60 * 15, max: 3 },
      "/reset-password": { window: 60, max: 5 },
    },
  },
  advanced: {
    useSecureCookies: process.env.NODE_ENV === "production",
  },
  databaseHooks: {
    user: {
      create: {
        after: async (u, ctx) => {
          // The sign-up form sends the browser's time zone, so the account starts in it.
          const tz = ctx?.headers?.get("x-timezone");
          const data = isValidTimeZone(tz) ? { ...DEFAULT_PREFERENCES, timezone: tz } : DEFAULT_PREFERENCES;
          await db.insert(preferences).values({ userId: u.id, data }).onConflictDoNothing();
          await db.insert(areas).values(STARTER_AREAS.map((a, i) => ({ ...a, userId: u.id, sortOrder: i })));
        },
      },
    },
  },
  plugins: [
    passkey({ rpID: new URL(appUrl).hostname, rpName: "LifePilot", origin: appUrl }),
    nextCookies(),
  ],
});

export type SessionUser = typeof auth.$Infer.Session.user;
