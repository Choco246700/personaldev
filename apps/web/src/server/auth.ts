import "server-only";
import { passkey } from "@better-auth/passkey";
import { DEFAULT_PREFERENCES } from "@lifepilot/core/schemas";
import { areas, preferences, schema } from "@lifepilot/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { db } from "./db";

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
    autoSignIn: true,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 60 * 5 },
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customRules: {
      "/sign-in/email": { window: 60, max: 8 },
      "/sign-up/email": { window: 60, max: 5 },
    },
  },
  advanced: {
    useSecureCookies: process.env.NODE_ENV === "production",
  },
  databaseHooks: {
    user: {
      create: {
        after: async (u) => {
          await db.insert(preferences).values({ userId: u.id, data: DEFAULT_PREFERENCES }).onConflictDoNothing();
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
