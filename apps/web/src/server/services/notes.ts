import "server-only";
import { noteInput, notePatch } from "@lifepilot/core/schemas";
import { notes, tasks } from "@lifepilot/db";
import { and, desc, eq, getTableColumns, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db";
import { HttpError, notFound } from "../http";

const { search: _search, ...noteColumns } = getTableColumns(notes);
export type NoteRow = Omit<typeof notes.$inferSelect, "search">;

async function assertTask(userId: string, taskId?: string | null) {
  if (!taskId) return;
  const [t] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)));
  if (!t) throw new HttpError(422, "invalid", "The linked task doesn't exist.");
}

export async function listNotes(userId: string, opts: { q?: string; archived?: boolean }) {
  const where: SQL[] = [eq(notes.userId, userId), eq(notes.archived, opts.archived ?? false)];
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
  await assertTask(userId, input.taskId);
  const [n] = await db
    .insert(notes)
    .values({ ...input, userId, tags: input.tags.map((t) => t.toLowerCase()) })
    .returning(noteColumns);
  return n!;
}

export async function updateNote(userId: string, id: string, raw: unknown) {
  const patch = notePatch.parse(raw);
  await assertTask(userId, patch.taskId);
  const [n] = await db
    .update(notes)
    .set({ ...patch, tags: patch.tags?.map((t) => t.toLowerCase()) })
    .where(and(eq(notes.id, id), eq(notes.userId, userId)))
    .returning(noteColumns);
  if (!n) throw notFound("That note");
  return n;
}

export async function deleteNote(userId: string, id: string) {
  const res = await db
    .delete(notes)
    .where(and(eq(notes.id, id), eq(notes.userId, userId)))
    .returning({ id: notes.id });
  if (!res.length) throw notFound("That note");
}
