import "server-only";
import { areas, householdMembers, user } from "@lifepilot/db";
import { and, eq, inArray, or, type AnyColumn, type SQL } from "drizzle-orm";
import { db } from "./db";
import { HttpError } from "./http";

/**
 * Who can see what, in one place.
 *
 * Tasks, events, notes and bills belong to the person who added them
 * (`user_id`) and may sit in an area. When an area's owner shares it with
 * their household, everything in it is visible to and editable by every
 * member, whoever added it. Nothing else is shared this way.
 */

/** Ids of the areas shared with the user's household, their own shared areas included. */
export function sharedAreaIds(userId: string) {
  return db
    .select({ id: areas.id })
    .from(areas)
    .innerJoin(householdMembers, eq(householdMembers.householdId, areas.householdId))
    .where(eq(householdMembers.userId, userId));
}

/** Rows the user can see and change: their own, and anything in an area shared with their household. */
export function visibleTo(t: { userId: AnyColumn; areaId: AnyColumn }, userId: string): SQL {
  return or(eq(t.userId, userId), inArray(t.areaId, sharedAreaIds(userId)))!;
}

/** The household the user belongs to, if any. */
export async function householdOf(userId: string) {
  const [m] = await db.select().from(householdMembers).where(eq(householdMembers.userId, userId));
  return m ?? null;
}

/**
 * Checks an area the user wants to put an item in: one of their own, or one
 * shared with their household. `owner` is who added the item, when it
 * exists already: someone else's item can only move between shared areas,
 * since taking it out of them would hide it from the person moving it.
 * `undefined` means the area isn't changing.
 */
export async function checkArea(userId: string, areaId: string | null | undefined, owner?: string) {
  if (areaId === undefined) return;
  const othersItem = owner !== undefined && owner !== userId;
  if (areaId === null) {
    if (othersItem) throw await keepShared(owner);
    return;
  }
  const [a] = await db
    .select({ id: areas.id, userId: areas.userId, householdId: areas.householdId })
    .from(areas)
    .where(and(eq(areas.id, areaId), or(eq(areas.userId, userId), inArray(areas.id, sharedAreaIds(userId)))));
  if (!a) throw new HttpError(422, "invalid", "That area doesn't exist.");
  if (othersItem && !a.householdId) throw await keepShared(owner);
}

async function keepShared(owner: string) {
  const [u] = await db.select({ name: user.name }).from(user).where(eq(user.id, owner));
  const who = u?.name.split(" ")[0] || "The person who added it";
  return new HttpError(403, "not_yours", `${who} added this, so it stays in a shared area. Move it to another shared area, or ask ${u ? who : "them"} to take it out.`);
}
