import "server-only";
import { DEFAULT_PREFERENCES, preferencesInput, preferencesPatch, type Preferences } from "@lifepilot/core/schemas";
import { coarsePlace } from "@lifepilot/core/sun";
import { isValidTimeZone } from "@lifepilot/core/time";
import { preferences } from "@lifepilot/db";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { HttpError } from "../http";

export async function getPreferences(userId: string): Promise<Preferences> {
  const [row] = await db.select().from(preferences).where(eq(preferences.userId, userId));
  const merged = { ...DEFAULT_PREFERENCES, ...((row?.data as Partial<Preferences> | undefined) ?? {}) };
  const parsed = preferencesInput.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_PREFERENCES;
}

export async function updatePreferences(userId: string, raw: unknown): Promise<Preferences> {
  const patch = preferencesPatch.parse(raw);
  if (patch.timezone && !isValidTimeZone(patch.timezone)) {
    throw new HttpError(422, "invalid", "That time zone isn't recognised.");
  }
  // Sun times don't need more than about a kilometre, so nothing finer is kept.
  if (patch.location) patch.location = coarsePlace(patch.location);
  const next = preferencesInput.parse({ ...(await getPreferences(userId)), ...patch });
  await db
    .insert(preferences)
    .values({ userId, data: next })
    .onConflictDoUpdate({ target: preferences.userId, set: { data: next } });
  return next;
}
