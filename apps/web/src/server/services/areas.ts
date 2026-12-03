import "server-only";
import { areaInput } from "@lifepilot/core/schemas";
import { areas } from "@lifepilot/db";
import { and, asc, eq } from "drizzle-orm";
import { db } from "../db";
import { notFound } from "../http";

export async function listAreas(userId: string) {
  return db.select().from(areas).where(eq(areas.userId, userId)).orderBy(asc(areas.sortOrder), asc(areas.createdAt));
}

export async function createArea(userId: string, raw: unknown) {
  const input = areaInput.parse(raw);
  const [a] = await db.insert(areas).values({ ...input, userId, sortOrder: Date.now() / 1000 }).returning();
  return a!;
}

export async function updateArea(userId: string, id: string, raw: unknown) {
  const input = areaInput.partial().parse(raw);
  const [a] = await db
    .update(areas)
    .set(input)
    .where(and(eq(areas.id, id), eq(areas.userId, userId)))
    .returning();
  if (!a) throw notFound("That area");
  return a;
}

export async function deleteArea(userId: string, id: string) {
  const res = await db.delete(areas).where(and(eq(areas.id, id), eq(areas.userId, userId))).returning({ id: areas.id });
  if (!res.length) throw notFound("That area");
}
