import "server-only";
import { documents, events, notes, reminders, tasks } from "@lifepilot/db";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { visibleTo } from "../access";
import { db } from "../db";
import { readableBy } from "./documents";

export interface SearchResult {
  type: "task" | "note" | "event" | "reminder" | "document";
  id: string;
  title: string;
  snippet: string | null;
  date: string | null;
  status?: string;
  rank: number;
}

const HEADLINE = "StartSel=<mark>,StopSel=</mark>,MaxWords=18,MinWords=6,ShortWord=2,MaxFragments=1";

/**
 * Searches everything the user has stored in LifePilot, and what their household shares with them: full-text (weighted
 * title over body) with a substring fallback for partial words. Snippets mark
 * matching words with <mark>; the client renders only those tags.
 */
export async function searchAll(userId: string, raw: string): Promise<SearchResult[]> {
  const term = raw.trim().slice(0, 200);
  if (!term) return [];
  const like = `%${term.replace(/[%_\\]/g, "\\$&")}%`;
  const tsq = sql`websearch_to_tsquery('simple', ${term})`;
  const prefixQ = sql`to_tsquery('simple', ${term
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean)
    .map((w) => `${w}:*`)
    .join(" & ") || "''"})`;

  const [t, n, e, r, d] = await Promise.all([
    db
      .select({
        id: tasks.id,
        title: tasks.title,
        status: tasks.status,
        date: tasks.dueAt,
        snippet: sql<string | null>`case when ${tasks.notes} is null then null else ts_headline('simple', ${tasks.notes}, ${tsq}, ${HEADLINE}) end`,
        rank: sql<number>`ts_rank(${tasks.search}, ${prefixQ}) + case when ${tasks.title} ilike ${like} then 0.5 else 0 end`,
      })
      .from(tasks)
      .where(and(visibleTo(tasks, userId), or(sql`${tasks.search} @@ ${prefixQ}`, ilike(tasks.title, like), ilike(tasks.notes, like))))
      .limit(20),
    db
      .select({
        id: notes.id,
        title: notes.title,
        date: notes.updatedAt,
        snippet: sql<string | null>`ts_headline('simple', ${notes.body}, ${prefixQ}, ${HEADLINE})`,
        rank: sql<number>`ts_rank(${notes.search}, ${prefixQ}) + case when ${notes.title} ilike ${like} then 0.5 else 0 end`,
      })
      .from(notes)
      .where(and(visibleTo(notes, userId), or(sql`${notes.search} @@ ${prefixQ}`, ilike(notes.title, like), ilike(notes.body, like))))
      .limit(20),
    db
      .select({ id: events.id, title: events.title, date: events.startsAt, snippet: events.location })
      .from(events)
      .where(
        and(
          visibleTo(events, userId),
          or(ilike(events.title, like), ilike(events.description, like), ilike(events.location, like)),
        ),
      )
      .orderBy(desc(events.startsAt))
      .limit(15),
    db
      .select({ id: reminders.id, title: reminders.title, date: reminders.remindAt, status: reminders.status })
      .from(reminders)
      .where(and(eq(reminders.userId, userId), ilike(reminders.title, like)))
      .orderBy(desc(reminders.remindAt))
      .limit(10),
    db
      .select({
        id: documents.id,
        title: documents.title,
        date: documents.createdAt,
        snippet: sql<string | null>`case when ${documents.text} is null then null else ts_headline('simple', left(${documents.text}, 20000), ${prefixQ}, ${HEADLINE}) end`,
        rank: sql<number>`ts_rank(${documents.search}, ${prefixQ}) + case when ${documents.title} ilike ${like} then 0.5 else 0 end`,
      })
      .from(documents)
      .where(and(readableBy(userId), or(sql`${documents.search} @@ ${prefixQ}`, ilike(documents.title, like), ilike(documents.fileName, like))))
      .limit(15),
  ]);

  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  const results: SearchResult[] = [
    ...t.map((x) => ({ type: "task" as const, id: x.id, title: x.title, snippet: x.snippet, date: iso(x.date), status: x.status, rank: Number(x.rank) + 0.2 })),
    ...n.map((x) => ({ type: "note" as const, id: x.id, title: x.title || "Untitled note", snippet: x.snippet, date: iso(x.date), rank: Number(x.rank) + 0.1 })),
    ...e.map((x) => ({ type: "event" as const, id: x.id, title: x.title, snippet: x.snippet, date: iso(x.date), rank: 0.3 })),
    ...d.map((x) => ({ type: "document" as const, id: x.id, title: x.title, snippet: x.snippet, date: iso(x.date), rank: Number(x.rank) + 0.15 })),
    ...r.map((x) => ({ type: "reminder" as const, id: x.id, title: x.title, snippet: null, date: iso(x.date), status: x.status, rank: 0.25 })),
  ];
  return results.sort((a, b) => b.rank - a.rank).slice(0, 40);
}
