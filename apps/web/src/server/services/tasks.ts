import "server-only";
import { nextOccurrence } from "@lifepilot/core/recurrence";
import { taskInput, taskPatch, type TaskQuery } from "@lifepilot/core/schemas";
import { dayRangeIn } from "@lifepilot/core/time";
import { areas, goals, tasks } from "@lifepilot/db";
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNull, lt, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import { db } from "../db";
import { HttpError, notFound } from "../http";

const { search: _search, ...taskColumns } = getTableColumns(tasks);
export type TaskRow = Omit<typeof tasks.$inferSelect, "search">;
export type TaskWithSubtasks = TaskRow & { subtasks: TaskRow[] };

const DONE: ("completed" | "archived")[] = ["completed", "archived"];

async function assertArea(userId: string, areaId: string | null | undefined) {
  if (!areaId) return;
  const [a] = await db.select({ id: areas.id }).from(areas).where(and(eq(areas.id, areaId), eq(areas.userId, userId)));
  if (!a) throw new HttpError(422, "invalid", "That area doesn't exist.");
}

async function assertGoal(userId: string, goalId: string | null | undefined) {
  if (!goalId) return;
  const [g] = await db.select({ id: goals.id }).from(goals).where(and(eq(goals.id, goalId), eq(goals.userId, userId)));
  if (!g) throw new HttpError(422, "invalid", "That goal doesn't exist.");
}

async function assertParent(userId: string, parentId: string | null | undefined, selfId?: string) {
  if (!parentId) return;
  if (parentId === selfId) throw new HttpError(422, "invalid", "A task can't be its own subtask.");
  const [p] = await db
    .select({ id: tasks.id, parentId: tasks.parentId })
    .from(tasks)
    .where(and(eq(tasks.id, parentId), eq(tasks.userId, userId)));
  if (!p) throw new HttpError(422, "invalid", "The parent task doesn't exist.");
  if (p.parentId) throw new HttpError(422, "invalid", "Subtasks can only go one level deep.");
}

export async function getTask(userId: string, id: string): Promise<TaskWithSubtasks> {
  const [row] = await db
    .select(taskColumns)
    .from(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)));
  if (!row) throw notFound("That task");
  const subtasks = await db
    .select(taskColumns)
    .from(tasks)
    .where(and(eq(tasks.parentId, id), eq(tasks.userId, userId)))
    .orderBy(asc(tasks.sortOrder), asc(tasks.createdAt));
  return { ...row, subtasks };
}

export async function listTasks(userId: string, q: TaskQuery, tz: string): Promise<TaskWithSubtasks[]> {
  const [todayStart, todayEnd] = dayRangeIn(new Date(), tz);
  const where: SQL[] = [eq(tasks.userId, userId), isNull(tasks.parentId)];
  let order: SQL[] = [asc(sql`${tasks.dueAt} is null`), asc(tasks.dueAt), desc(tasks.priority), asc(tasks.createdAt)];

  switch (q.view) {
    case "today":
      where.push(notInArray(tasks.status, DONE));
      where.push(or(lt(tasks.dueAt, todayEnd), eq(tasks.status, "in_progress"))!);
      break;
    case "upcoming":
      where.push(notInArray(tasks.status, DONE), gte(tasks.dueAt, todayEnd));
      break;
    case "overdue":
      where.push(notInArray(tasks.status, DONE), lt(tasks.dueAt, todayStart));
      break;
    case "inbox":
      where.push(eq(tasks.status, "inbox"), isNull(tasks.dueAt));
      order = [desc(tasks.createdAt)];
      break;
    case "someday":
      where.push(notInArray(tasks.status, [...DONE, "inbox" as const]), isNull(tasks.dueAt));
      break;
    case "completed":
      where.push(eq(tasks.status, "completed"));
      order = [desc(tasks.completedAt)];
      break;
    default:
      where.push(notInArray(tasks.status, DONE));
  }
  if (q.status) where.push(eq(tasks.status, q.status));
  if (q.areaId) where.push(eq(tasks.areaId, q.areaId));
  if (q.priority !== undefined) where.push(eq(tasks.priority, q.priority));
  if (q.tag) where.push(sql`${q.tag.toLowerCase()} = any(${tasks.tags})`);
  if (q.q?.trim()) {
    const term = q.q.trim();
    where.push(
      or(sql`${tasks.search} @@ websearch_to_tsquery('simple', ${term})`, sql`${tasks.title} ilike ${"%" + term + "%"}`)!,
    );
  }

  const rows = await db
    .select(taskColumns)
    .from(tasks)
    .where(and(...where))
    .orderBy(...order)
    .limit(q.view === "completed" ? 200 : 500);

  if (rows.length === 0) return [];
  const subs = await db
    .select(taskColumns)
    .from(tasks)
    .where(and(eq(tasks.userId, userId), inArray(tasks.parentId, rows.map((r) => r.id))))
    .orderBy(asc(tasks.sortOrder), asc(tasks.createdAt));
  const byParent = new Map<string, TaskRow[]>();
  for (const s of subs) byParent.set(s.parentId!, [...(byParent.get(s.parentId!) ?? []), s]);
  return rows.map((r) => ({ ...r, subtasks: byParent.get(r.id) ?? [] }));
}

const toDate = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : new Date(v));

export async function createTask(userId: string, raw: unknown) {
  const input = taskInput.parse(raw);
  await Promise.all([assertArea(userId, input.areaId), assertParent(userId, input.parentId), assertGoal(userId, input.goalId)]);
  // A dated task has been sorted already: it doesn't belong in the inbox.
  const status = input.status === "inbox" && input.dueAt ? "scheduled" : input.status;
  const [row] = await db
    .insert(tasks)
    .values({
      ...input,
      userId,
      status,
      tags: input.tags.map((t) => t.toLowerCase()),
      dueAt: toDate(input.dueAt),
      startAt: toDate(input.startAt),
      sortOrder: Date.now() / 1000,
      completedAt: status === "completed" ? new Date() : null,
    })
    .returning(taskColumns);
  return { ...row!, subtasks: [] as TaskRow[] };
}

export async function updateTask(userId: string, id: string, raw: unknown, tz: string) {
  const patch = taskPatch.parse(raw) as z.infer<typeof taskPatch>;
  const current = await getTask(userId, id);
  await Promise.all([assertArea(userId, patch.areaId), assertParent(userId, patch.parentId, id), assertGoal(userId, patch.goalId)]);

  const { postponed, ...fields } = patch;
  const values: Partial<typeof tasks.$inferInsert> = {
    ...fields,
    dueAt: toDate(fields.dueAt),
    startAt: toDate(fields.startAt),
    tags: fields.tags?.map((t) => t.toLowerCase()),
  };
  if (postponed) values.postponeCount = current.postponeCount + 1;

  let next: TaskRow | null = null;
  const completing = fields.status === "completed" && current.status !== "completed";
  if (completing) {
    values.completedAt = new Date();
    // Recurring task: schedule the next occurrence as a fresh task.
    const rule = fields.recurrence ?? current.recurrence;
    const anchor = current.dueAt;
    if (rule && anchor) {
      const nextDue = nextOccurrence(rule, anchor, new Date(Math.max(Date.now(), anchor.getTime())), tz);
      if (nextDue) {
        const [created] = await db
          .insert(tasks)
          .values({
            userId,
            title: current.title,
            notes: current.notes,
            status: "scheduled",
            priority: current.priority,
            dueAt: nextDue,
            dueHasTime: current.dueHasTime,
            estimateMinutes: current.estimateMinutes,
            areaId: current.areaId,
            goalId: current.goalId,
            tags: current.tags,
            recurrence: rule,
            sortOrder: Date.now() / 1000,
          })
          .returning(taskColumns);
        next = created ?? null;
        // The finished instance no longer repeats; the new one carries the rule.
        values.recurrence = null;
      }
    }
  } else if (fields.status && fields.status !== "completed" && current.status === "completed") {
    values.completedAt = null;
  }

  const [row] = await db
    .update(tasks)
    .set(values)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
    .returning(taskColumns);
  return { task: { ...row!, subtasks: current.subtasks }, next };
}

export async function deleteTask(userId: string, id: string) {
  const res = await db
    .delete(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
    .returning({ id: tasks.id });
  if (!res.length) throw notFound("That task");
}

/** Tasks the planner may consider for a day. */
export async function plannableTasks(userId: string, until: Date) {
  return db
    .select(taskColumns)
    .from(tasks)
    .where(
      and(
        eq(tasks.userId, userId),
        notInArray(tasks.status, [...DONE, "waiting" as const]),
        or(
          lt(tasks.dueAt, until),
          inArray(tasks.status, ["next", "in_progress"]),
          and(gte(tasks.priority, 2), ne(tasks.status, "inbox")),
        ),
      ),
    )
    .orderBy(asc(tasks.dueAt))
    .limit(60);
}
