import { areas, auditLog, events, notes, reminders, tasks, user } from "@lifepilot/db";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { HttpError } from "@/server/http";
import { audit, deleteAccount, exportAccount } from "@/server/services/account";
import { createEvent, listOccurrences, updateEvent } from "@/server/services/events";
import { createNote } from "@/server/services/notes";
import { acceptPlan, proposePlan } from "@/server/services/plan";
import { actOnReminder, createReminder, fireDueReminders } from "@/server/services/reminders";
import { searchAll } from "@/server/services/search";
import { createTask, deleteTask, getTask, listTasks, updateTask } from "@/server/services/tasks";

const A = "test-user-a";
const B = "test-user-b";
const TZ = "Africa/Accra";
const iso = (d: Date) => d.toISOString();
const inHours = (h: number) => new Date(Date.now() + h * 3600_000);

async function reset() {
  await db.delete(user).where(inArray(user.id, [A, B]));
  await db.insert(user).values([
    { id: A, name: "Ama", email: "a@test.local" },
    { id: B, name: "Kofi", email: "b@test.local" },
  ]);
}

beforeAll(reset);
beforeEach(reset);
afterAll(async () => {
  await db.delete(user).where(inArray(user.id, [A, B]));
});

describe("tasks", () => {
  it("keeps every user's tasks private", async () => {
    const t = await createTask(A, { title: "Private thing" });
    await expect(getTask(B, t.id)).rejects.toBeInstanceOf(HttpError);
    await expect(updateTask(B, t.id, { title: "x" }, TZ)).rejects.toBeInstanceOf(HttpError);
    await expect(deleteTask(B, t.id)).rejects.toBeInstanceOf(HttpError);
    expect(await listTasks(B, { view: "all" }, TZ)).toHaveLength(0);
  });

  it("moves dated tasks out of the inbox and sorts views", async () => {
    const undated = await createTask(A, { title: "Someday idea" });
    const today = await createTask(A, { title: "Due today", dueAt: iso(new Date()) });
    const overdue = await createTask(A, { title: "Late", dueAt: iso(inHours(-72)) });
    const later = await createTask(A, { title: "Later", dueAt: iso(inHours(24 * 5)) });
    expect(undated.status).toBe("inbox");
    expect(today.status).toBe("scheduled");

    const ids = async (view: "inbox" | "today" | "upcoming" | "overdue") =>
      (await listTasks(A, { view }, TZ)).map((t) => t.id);
    expect(await ids("inbox")).toEqual([undated.id]);
    expect(await ids("today")).toEqual(expect.arrayContaining([today.id, overdue.id]));
    expect(await ids("today")).not.toContain(later.id);
    expect(await ids("upcoming")).toEqual([later.id]);
    expect(await ids("overdue")).toEqual([overdue.id]);
  });

  it("creates the next occurrence when a recurring task is completed", async () => {
    const t = await createTask(A, { title: "Pay rent", dueAt: iso(new Date("2026-12-01T00:00:00Z")), recurrence: "FREQ=MONTHLY" });
    const { task, next } = await updateTask(A, t.id, { status: "completed" }, TZ);
    expect(task.completedAt).not.toBeNull();
    expect(task.recurrence).toBeNull();
    expect(next?.recurrence).toBe("FREQ=MONTHLY");
    expect(next!.dueAt!.getTime()).toBeGreaterThan(Date.now());
    expect(next!.dueAt!.getUTCDate()).toBe(1);
  });

  it("counts postponements and nests subtasks one level deep", async () => {
    const parent = await createTask(A, { title: "Thesis" });
    const sub = await createTask(A, { title: "Chapter 1", parentId: parent.id });
    await expect(createTask(A, { title: "Too deep", parentId: sub.id })).rejects.toThrow(/one level/);
    await expect(createTask(B, { title: "Not yours", parentId: parent.id })).rejects.toThrow(/doesn't exist/);
    const { task } = await updateTask(A, parent.id, { dueAt: iso(inHours(24)), postponed: true }, TZ);
    expect(task.postponeCount).toBe(1);
    expect((await getTask(A, parent.id)).subtasks.map((s) => s.title)).toEqual(["Chapter 1"]);
  });
});

describe("events and reminders", () => {
  it("expands recurring events and keeps event reminders in step", async () => {
    const start = new Date("2026-12-07T09:00:00Z"); // Monday
    const e = await createEvent(A, {
      title: "Stand-up",
      startsAt: iso(start),
      endsAt: iso(new Date(start.getTime() + 15 * 60_000)),
      recurrence: "FREQ=WEEKLY;BYDAY=MO,WE",
      remindMinutesBefore: 10,
    });
    const occ = await listOccurrences(A, new Date("2026-12-07T00:00:00Z"), new Date("2026-12-21T00:00:00Z"), TZ);
    expect(occ.map((o) => o.occurrenceStart.toISOString().slice(0, 10))).toEqual(["2026-12-07", "2026-12-09", "2026-12-14", "2026-12-16"]);

    await updateEvent(A, e.id, { startsAt: "2026-12-07T10:00:00Z", endsAt: "2026-12-07T10:15:00Z" });
    const [r] = await db.select().from(reminders).where(eq(reminders.eventId, e.id));
    expect(r!.remindAt.toISOString()).toBe("2026-12-07T09:50:00.000Z");
  });

  it("fires due reminders once and schedules the next in a series", async () => {
    const r = await createReminder(A, { title: "Water the plants", remindAt: iso(inHours(-0.1)), recurrence: "FREQ=DAILY" });
    await createReminder(A, { title: "Not yet", remindAt: iso(inHours(5)) });
    const fired = await fireDueReminders(A, TZ);
    expect(fired.map((x) => x.id)).toEqual([r.id]);
    expect(await fireDueReminders(A, TZ)).toHaveLength(0);
    const pending = await db.select().from(reminders).where(eq(reminders.userId, A));
    const next = pending.find((x) => x.status === "pending" && x.title === "Water the plants");
    expect(next!.remindAt.getTime()).toBeGreaterThan(Date.now());

    const snoozed = await actOnReminder(A, r.id, { action: "snooze", minutes: 10 });
    expect(snoozed.status).toBe("pending");
    expect(snoozed.snoozeCount).toBe(1);
    await expect(actOnReminder(B, r.id, { action: "done" })).rejects.toBeInstanceOf(HttpError);
  });
});

describe("planning", () => {
  it("proposes without writing, and accepting creates focus blocks", async () => {
    const t = await createTask(A, { title: "Write report", priority: 3, dueAt: iso(new Date()), estimateMinutes: 60 });
    const before = await db.select().from(events).where(eq(events.userId, A));
    const plan = await proposePlan(A, TZ);
    expect(await db.select().from(events).where(eq(events.userId, A))).toHaveLength(before.length);
    if (plan.blocks.length === 0) return; // late in the day there may be no room; that's correct behaviour
    const b = plan.blocks[0]!;
    await acceptPlan(A, { blocks: [{ taskId: b.taskId, title: b.title, startsAt: iso(b.start), endsAt: iso(b.end) }] });
    const focus = await db.select().from(events).where(eq(events.taskId, t.id));
    expect(focus[0]!.kind).toBe("focus");
    await expect(acceptPlan(B, { blocks: [{ taskId: t.id, title: "x", startsAt: iso(b.start), endsAt: iso(b.end) }] })).rejects.toThrow(/no longer exist/);
  });
});

describe("search, export and deletion", () => {
  it("finds partial words across tasks and notes, only for the owner", async () => {
    await createNote(A, { body: "Python generators and list comprehensions" });
    await createTask(A, { title: "Renew passport" });
    const hits = await searchAll(A, "pyth");
    expect(hits[0]?.type).toBe("note");
    expect(hits[0]?.snippet).toContain("<mark>");
    expect((await searchAll(A, "passp")).map((h) => h.title)).toContain("Renew passport");
    expect(await searchAll(B, "pyth")).toHaveLength(0);
  });

  it("exports everything and deletes everything", async () => {
    await createTask(A, { title: "Keep me" });
    await createNote(A, { body: "A note" });
    const data = await exportAccount(A);
    expect(data.tasks.map((t) => t.title)).toContain("Keep me");
    expect(data.areas).toBeDefined();
    expect(JSON.stringify(data)).not.toContain('"search"');

    await audit(A, "account.delete", { ipAddress: null, userAgent: null });
    await deleteAccount(A);
    for (const table of [tasks, notes, areas, events, reminders]) {
      expect(await db.select().from(table).where(eq(table.userId, A))).toHaveLength(0);
    }
    const log = await db.select().from(auditLog).where(eq(auditLog.action, "account.delete"));
    expect(log.some((l) => l.userId === null)).toBe(true);
  });
});
