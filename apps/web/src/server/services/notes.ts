import "server-only";
import { noteInput, notePatch } from "@lifepilot/core/schemas";
import { notes, tasks } from "@lifepilot/db";
import { and, desc, eq, getTableColumns, ilike, or, sql, type SQL } from "drizzle-orm";
import { checkArea, visibleTo } from "../access";
import { db } from "../db";
import { HttpError, notFound } from "../http";

const { search: _search, ...noteColumns } = getTableColumns(notes);
export type NoteRow = Omit<typeof notes.$inferSelect, "search">;

async function assertTask(userId: string, taskId?: string | null) {
  if (!taskId) return;
  const [t] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.id, taskId), visibleTo(tasks, userId)));
  if (!t) throw new HttpError(422, "invalid", "The linked task doesn't exist.");
}

export async function listNotes(userId: string, opts: { q?: string; archived?: boolean; areaId?: string }) {
  const where: SQL[] = [visibleTo(notes, userId), eq(notes.archived, opts.archived ?? false)];
  if (opts.areaId) where.push(eq(notes.areaId, opts.areaId));
  const term = opts.q?.trim();
  if (term) {
    where.push(
      or(
        sql`${notes.search} @@ websearch_to_tsquery('simple', ${term})`,
        ilike(notes.title, `%${term}%`),
        ilike(notes.body, `%${term}%`),
      )!,
    );
  }
  return db
    .select(noteColumns)
    .from(notes)
    .where(and(...where))
    .orderBy(desc(notes.pinned), desc(notes.updatedAt))
    .limit(500);
}

export async function createNote(userId: string, raw: unknown) {
  const input = noteInput.parse(raw);
  await Promise.all([assertTask(userId, input.taskId), checkArea(userId, input.areaId)]);
  const [n] = await db
    .insert(notes)
    .values({ ...input, userId, tags: input.tags.map((t) => t.toLowerCase()) })
    .returning(noteColumns);
  return n!;
}

export async function updateNote(userId: string, id: string, raw: unknown) {
  const patch = notePatch.parse(raw);
  const [current] = await db.select({ userId: notes.userId }).from(notes).where(and(eq(notes.id, id), visibleTo(notes, userId)));
  if (!current) throw notFound("That note");
  await Promise.all([assertTask(userId, patch.taskId), checkArea(userId, patch.areaId, current.userId)]);
  const [n] = await db
    .update(notes)
    .set({ ...patch, tags: patch.tags?.map((t) => t.toLowerCase()) })
    .where(eq(notes.id, id))
    .returning(noteColumns);
  return n!;
}

export async function deleteNote(userId: string, id: string) {
  const res = await db
    .delete(notes)
    .where(and(eq(notes.id, id), visibleTo(notes, userId)))
    .returning({ id: notes.id });
  if (!res.length) throw notFound("That note");
}
