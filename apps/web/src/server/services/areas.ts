import "server-only";
import { areaInput, areaPatch } from "@lifepilot/core/schemas";
import { areas, bills, householdMembers, user } from "@lifepilot/db";
import { and, asc, eq, getTableColumns, inArray, or } from "drizzle-orm";
import { householdOf, sharedAreaIds } from "../access";
import { db } from "../db";
import { HttpError, notFound } from "../http";
import { finish, loseAccess, pruneReminders } from "./household";

export type AreaRow = typeof areas.$inferSelect & { mine: boolean; ownerName: string | null };

/** The user's own areas, then the ones other members share with them. */
export async function listAreas(userId: string): Promise<AreaRow[]> {
  const rows = await db
    .select({ ...getTableColumns(areas), ownerName: user.name })
    .from(areas)
    .innerJoin(user, eq(user.id, areas.userId))
    .where(or(eq(areas.userId, userId), inArray(areas.id, sharedAreaIds(userId))))
    .orderBy(asc(areas.sortOrder), asc(areas.createdAt));
  const out = rows.map((r) => ({ ...r, mine: r.userId === userId, ownerName: r.userId === userId ? null : r.ownerName }));
  return [...out.filter((a) => a.mine), ...out.filter((a) => !a.mine)];
}

export async function createArea(userId: string, raw: unknown) {
  const input = areaInput.parse(raw);
  const [a] = await db.insert(areas).values({ ...input, userId, sortOrder: Math.floor(Date.now() / 1000) }).returning();
  return { ...a!, mine: true, ownerName: null };
}

async function ownArea(userId: string, id: string) {
  const [a] = await db.select().from(areas).where(eq(areas.id, id));
  if (!a) throw notFound("That area");
  if (a.userId !== userId) {
    const shared = a.householdId && (await householdOf(userId))?.householdId === a.householdId;
    if (!shared) throw notFound("That area");
    throw new HttpError(403, "not_owner", "Only the person who made this area can change it.");
  }
  return a;
}

/**
 * Renames or recolours an area, or shares it with the household. When it
 * stops being shared, everyone else takes back what they added to it.
 */
export async function updateArea(userId: string, id: string, raw: unknown) {
  const { shared, ...input } = areaPatch.parse(raw);
  const current = await ownArea(userId, id);
  const values: Partial<typeof areas.$inferInsert> = { ...input };
  let billIds: string[] = [];

  const a = await db.transaction(async (tx) => {
    if (shared === true && !current.householdId) {
      const m = await householdOf(userId);
      if (!m) throw new HttpError(409, "no_household", "Start or join a household first, under Settings.");
      values.householdId = m.householdId;
      // Its bills start reminding everyone.
      billIds = (await tx.select({ id: bills.id }).from(bills).where(eq(bills.areaId, id))).map((b) => b.id);
    } else if (shared === false && current.householdId) {
      const members = await tx.select({ userId: householdMembers.userId }).from(householdMembers).where(eq(householdMembers.householdId, current.householdId));
      billIds = (await tx.select({ id: bills.id }).from(bills).where(eq(bills.areaId, id))).map((b) => b.id);
      billIds.push(...(await loseAccess(tx, [id], members.map((m) => m.userId).filter((u) => u !== userId), "take")));
      values.householdId = null;
      const [row] = await tx.update(areas).set(values).where(eq(areas.id, id)).returning();
      await pruneReminders(tx, members.map((m) => m.userId));
      return row!;
    }
    const [row] = Object.keys(values).length ? await tx.update(areas).set(values).where(eq(areas.id, id)).returning() : [current];
    return row!;
  });
  await finish(billIds);
  return { ...a, mine: true, ownerName: null };
}

export async function deleteArea(userId: string, id: string) {
  const a = await ownArea(userId, id);
  // Things in it stay with whoever added them, without an area (the foreign keys set it to null).
  const billIds = (await db.select({ id: bills.id }).from(bills).where(eq(bills.areaId, id))).map((b) => b.id);
  await db.transaction(async (tx) => {
    await tx.delete(areas).where(and(eq(areas.id, id), eq(areas.userId, userId)));
    if (a.householdId) {
      const members = await tx.select({ userId: householdMembers.userId }).from(householdMembers).where(eq(householdMembers.householdId, a.householdId));
      await pruneReminders(tx, members.map((m) => m.userId));
    }
  });
  if (a.householdId) await finish(billIds);
}
