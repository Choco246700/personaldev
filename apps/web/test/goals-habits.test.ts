import { addDay, localDay } from "@lifepilot/core/habits";
import { reminders, user } from "@lifepilot/db";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { exportAccount } from "@/server/services/account";
import { addEntry, addMilestone, createGoal, deleteEntry, getGoal, listGoals, updateGoal, updateMilestone } from "@/server/services/goals";
import { checkIn, createHabit, deleteHabit, listHabits, uncheck, updateHabit } from "@/server/services/habits";
import { actOnReminder, fireDueReminders } from "@/server/services/reminders";
import { createTask, updateTask } from "@/server/services/tasks";

const A = "habit-user-a";
const B = "habit-user-b";
const TZ = "Africa/Accra";
const today = () => localDay(new Date(), TZ);

beforeEach(async () => {
  await db.delete(user).where(inArray(user.id, [A, B]));
  await db.insert(user).values([
    { id: A, name: "Ama", email: "habit-a@test.local" },
    { id: B, name: "Kofi", email: "habit-b@test.local" },
  ]);
});
afterAll(async () => {
  await db.delete(user).where(inArray(user.id, [A, B]));
});

describe("habits", () => {
  it("checks in, keeps a streak, and refuses future or long-ago days", async () => {
    const h = await createHabit(A, { title: "Read 10 pages", schedule: { kind: "daily" } }, TZ);
    expect(h.startDay).toBe(today());
    expect(h.stats.current).toBe(0);

    await checkIn(A, h.id, { day: addDay(today(), -1) }, TZ);
    const after = await checkIn(A, h.id, { day: today() }, TZ);
    expect(after.startDay).toBe(addDay(today(), -1)); // backfill moved the start back
    expect(after.stats).toMatchObject({ current: 2, best: 2, doneToday: true });
    expect(after.recent).toEqual([addDay(today(), -1), today()]);

    // Checking in twice is harmless.
    expect((await checkIn(A, h.id, { day: today() }, TZ)).stats.current).toBe(2);

    await expect(checkIn(A, h.id, { day: addDay(today(), 1) }, TZ)).rejects.toMatchObject({ status: 422 });
    await expect(checkIn(A, h.id, { day: addDay(today(), -8) }, TZ)).rejects.toMatchObject({ status: 422 });

    const undone = await uncheck(A, h.id, { day: today() }, TZ);
    expect(undone.stats).toMatchObject({ current: 1, doneToday: false });
  });

  it("keeps habits private to their owner", async () => {
    const h = await createHabit(A, { title: "Stretch", schedule: { kind: "weekly", times: 3 } }, TZ);
    await expect(checkIn(B, h.id, { day: today() }, TZ)).rejects.toMatchObject({ status: 404 });
    await expect(updateHabit(B, h.id, { title: "x" }, TZ)).rejects.toMatchObject({ status: 404 });
    await expect(deleteHabit(B, h.id)).rejects.toMatchObject({ status: 404 });
    expect(await listHabits(B, TZ)).toEqual([]);
  });

  it("archives and restores", async () => {
    const h = await createHabit(A, { title: "Journal", schedule: { kind: "days", days: [1, 3, 5] } }, TZ);
    await updateHabit(A, h.id, { archived: true }, TZ);
    expect(await listHabits(A, TZ)).toHaveLength(0);
    expect(await listHabits(A, TZ, { archived: true })).toHaveLength(1);
    await updateHabit(A, h.id, { archived: false }, TZ);
    expect(await listHabits(A, TZ)).toHaveLength(1);
  });
});

describe("habit reminders", () => {
  const pending = (habitId: string) =>
    db.select().from(reminders).where(and(eq(reminders.habitId, habitId), eq(reminders.status, "pending")));

  it("schedules one nudge at the chosen time, and moves or removes it with the habit", async () => {
    const h = await createHabit(A, { title: "Walk", schedule: { kind: "daily" }, reminderTime: "18:00" }, TZ);
    const [r] = await pending(h.id);
    expect(r).toBeDefined();
    expect(r!.recurrence).toBe("FREQ=DAILY");
    expect(r!.remindAt.getTime()).toBeGreaterThan(Date.now());
    expect(r!.remindAt.toISOString()).toMatch(/T18:00:00/); // Accra is UTC+0

    await updateHabit(A, h.id, { reminderTime: "07:30" }, TZ);
    const moved = await pending(h.id);
    expect(moved).toHaveLength(1);
    expect(moved[0]!.remindAt.toISOString()).toMatch(/T07:30:00/);

    await updateHabit(A, h.id, { archived: true }, TZ);
    expect(await pending(h.id)).toHaveLength(0);
  });

  it("skips the nudge when the habit is already done that day, and keeps the series going", async () => {
    const h = await createHabit(A, { title: "Water plants", schedule: { kind: "daily" }, reminderTime: "18:00" }, TZ);
    // Pretend the nudge is due now.
    const due = new Date(Date.now() - 60_000);
    await db.update(reminders).set({ remindAt: due }).where(eq(reminders.habitId, h.id));
    await checkIn(A, h.id, { day: localDay(due, TZ) }, TZ);

    const fired = await fireDueReminders(A, TZ);
    expect(fired.filter((r) => r.habitId === h.id)).toHaveLength(0);
    const all = await db.select().from(reminders).where(eq(reminders.habitId, h.id));
    expect(all.find((r) => r.status === "done")).toBeDefined();
    expect(all.filter((r) => r.status === "pending")).toHaveLength(1); // the next day's nudge
  });

  it("delivers the nudge when the habit isn't done, and Done on it checks the habit in", async () => {
    const h = await createHabit(A, { title: "Meditate", schedule: { kind: "daily" }, reminderTime: "18:00" }, TZ);
    await db.update(reminders).set({ remindAt: new Date(Date.now() - 60_000) }).where(eq(reminders.habitId, h.id));
    const fired = (await fireDueReminders(A, TZ)).filter((r) => r.habitId === h.id);
    expect(fired).toHaveLength(1);

    await actOnReminder(A, fired[0]!.id, { action: "done" }, TZ);
    const [after] = await listHabits(A, TZ);
    expect(after!.recent).toEqual([localDay(fired[0]!.remindAt, TZ)]);
  });
});

describe("goals", () => {
  it("measures progress from milestones and linked tasks", async () => {
    const g = await createGoal(A, { title: "Launch the shop", targetDate: addDay(today(), 60) }, TZ);
    expect(g.progress).toBeNull();

    const withMs = await addMilestone(A, g.id, { title: "Pick a name" }, TZ);
    await addMilestone(A, g.id, { title: "Open the account" }, TZ);
    await updateMilestone(A, g.id, withMs.milestones[0]!.id, { done: true }, TZ);

    const t = await createTask(A, { title: "Design the logo", goalId: g.id });
    await updateTask(A, t.id, { status: "completed" }, TZ);
    await createTask(A, { title: "Order stock", goalId: g.id });

    const full = await getGoal(A, g.id, TZ);
    expect(full.counts).toEqual({ milestones: 2, milestonesDone: 1, tasks: 2, tasksDone: 1 });
    expect(full.progress).toBe(0.5);
    expect(full.pace).toBe("ahead"); // half done, barely any time gone
    expect(full.tasks.map((x) => x.title).sort()).toEqual(["Design the logo", "Order stock"]);
  });

  it("follows a number, downwards too, and steps back when an entry is removed", async () => {
    const g = await createGoal(A, { title: "Get fitter", measure: { unit: "kg", start: 82, target: 75 } }, TZ);
    expect(g.progress).toBe(0);
    await addEntry(A, g.id, { value: 80 }, TZ);
    const g2 = await addEntry(A, g.id, { value: 78.5 }, TZ);
    expect(g2.measureCurrent).toBe(78.5);
    expect(g2.progress).toBeCloseTo(0.5);

    const latest = g2.entries[0]!;
    const g3 = await deleteEntry(A, g.id, latest.id, TZ);
    expect(g3.measureCurrent).toBe(80);
  });

  it("refuses numbers on goals without a measure, and other people's goals", async () => {
    const g = await createGoal(A, { title: "Learn Twi" }, TZ);
    await expect(addEntry(A, g.id, { value: 3 }, TZ)).rejects.toMatchObject({ status: 422 });
    await expect(getGoal(B, g.id, TZ)).rejects.toMatchObject({ status: 404 });
    await expect(createTask(B, { title: "sneaky", goalId: g.id })).rejects.toMatchObject({ status: 422 });
    await expect(createHabit(B, { title: "sneaky", goalId: g.id, schedule: { kind: "daily" } }, TZ)).rejects.toMatchObject({ status: 422 });
  });

  it("lists by status and stamps completion", async () => {
    const g = await createGoal(A, { title: "Run 5k" }, TZ);
    const done = await updateGoal(A, g.id, { status: "done" }, TZ);
    expect(done.completedAt).not.toBeNull();
    expect(done.pace).toBeNull();
    expect(await listGoals(A, TZ)).toHaveLength(0);
    expect(await listGoals(A, TZ, { status: "done" })).toHaveLength(1);
    expect((await updateGoal(A, g.id, { status: "active" }, TZ)).completedAt).toBeNull();
  });

  it("links habits to goals and includes both in the export", async () => {
    const g = await createGoal(A, { title: "Sleep better" }, TZ);
    const h = await createHabit(A, { title: "Lights out by 23:00", goalId: g.id, schedule: { kind: "daily" } }, TZ);
    await checkIn(A, h.id, { day: today() }, TZ);
    expect((await getGoal(A, g.id, TZ)).habits.map((x) => x.id)).toEqual([h.id]);

    const out = await exportAccount(A);
    expect(out.goals.map((x) => x.title)).toEqual(["Sleep better"]);
    expect(out.habits[0]).toMatchObject({ title: "Lights out by 23:00", checkins: [today()] });
  });
});
