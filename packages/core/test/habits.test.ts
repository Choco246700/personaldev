import { describe, expect, it } from "vitest";
import { addDay, describeSchedule, goalPace, goalProgress, habitStats, isDueOn, localDay, scheduleRule, weekStart, weekdayOf } from "../src/habits";
import type { HabitSchedule } from "../src/habits";

// 2026-12-07 is a Monday.
const MON = "2026-12-07";
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDay(from, i));

describe("days", () => {
  it("adds days, knows weekdays and week starts", () => {
    expect(addDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDay("2024-03-01", -1)).toBe("2024-02-29");
    expect(weekdayOf(MON)).toBe(1);
    expect(weekStart("2026-12-10", 1)).toBe(MON);
    expect(weekStart("2026-12-10", 0)).toBe("2026-12-06");
    expect(weekStart(MON, 1)).toBe(MON);
  });
  it("knows today's date in a time zone", () => {
    const t = new Date("2026-12-07T23:30:00Z");
    expect(localDay(t, "Africa/Accra")).toBe("2026-12-07");
    expect(localDay(t, "Asia/Tokyo")).toBe("2026-12-08");
    expect(localDay(t, "America/Los_Angeles")).toBe("2026-12-07");
  });
});

describe("daily habits", () => {
  const daily = { kind: "daily" } as const;
  it("counts back from today, and today not done yet doesn't break the streak", () => {
    const today = addDay(MON, 4);
    expect(habitStats(daily, days(MON, 5), today, MON).current).toBe(5);
    const s = habitStats(daily, days(MON, 4), today, MON);
    expect(s).toMatchObject({ current: 4, doneToday: false });
  });
  it("breaks on a missed day, keeps the best, and ignores days before the start", () => {
    const today = addDay(MON, 9);
    const ins = [...days(MON, 5), ...days(addDay(MON, 7), 3), "2026-11-01"];
    const s = habitStats(daily, ins, today, MON);
    expect(s.current).toBe(3);
    expect(s.best).toBe(5);
    // 10 days due, today done: 8 of 10
    expect(s.rate).toBeCloseTo(8 / 10);
  });
  it("has no rate before anything was due", () => {
    expect(habitStats(daily, [], MON, MON).rate).toBeNull();
  });
});

describe("habits on set weekdays", () => {
  const mwf: HabitSchedule = { kind: "days", days: [1, 3, 5] };
  it("skips days it isn't due", () => {
    // Mon, Wed, Fri, then next Mon done; today is next Tuesday (not due).
    const ins = [MON, addDay(MON, 2), addDay(MON, 4), addDay(MON, 7)];
    const s = habitStats(mwf, ins, addDay(MON, 8), MON);
    expect(s.current).toBe(4);
    expect(isDueOn(mwf, addDay(MON, 1))).toBe(false);
  });
  it("breaks when a due day is missed", () => {
    const ins = [MON, addDay(MON, 4)]; // Wednesday missed
    expect(habitStats(mwf, ins, addDay(MON, 5), MON).current).toBe(1);
  });
});

describe("times-a-week habits", () => {
  const thrice = { kind: "weekly", times: 3 } as const;
  it("counts whole weeks, and an unfinished week doesn't break it", () => {
    const ins = [MON, addDay(MON, 2), addDay(MON, 5), addDay(MON, 7), addDay(MON, 8), addDay(MON, 10), addDay(MON, 14)];
    const s = habitStats(thrice, ins, addDay(MON, 15), MON);
    expect(s).toMatchObject({ current: 2, best: 2, unit: "week", week: { done: 1, target: 3 } });
  });
  it("counts this week once it's met", () => {
    const ins = [MON, addDay(MON, 1), addDay(MON, 2)];
    expect(habitStats(thrice, ins, addDay(MON, 2), MON)).toMatchObject({ current: 1, week: { done: 3 } });
  });
  it("breaks after a week that fell short", () => {
    const ins = [MON, addDay(MON, 1), addDay(MON, 2), addDay(MON, 7), addDay(MON, 14), addDay(MON, 15), addDay(MON, 16)];
    expect(habitStats(thrice, ins, addDay(MON, 16), MON).current).toBe(1);
  });
});

describe("describing schedules", () => {
  it("reads naturally", () => {
    expect(describeSchedule({ kind: "daily" })).toBe("Every day");
    expect(describeSchedule({ kind: "days", days: [5, 1, 3] })).toBe("Mon, Wed, Fri");
    expect(describeSchedule({ kind: "days", days: [1, 2, 3, 4, 5] })).toBe("Weekdays");
    expect(describeSchedule({ kind: "days", days: [6, 0] })).toBe("Weekends");
    expect(describeSchedule({ kind: "weekly", times: 1 })).toBe("Once a week");
    expect(describeSchedule({ kind: "weekly", times: 4 })).toBe("4 times a week");
  });
  it("gives reminder rules that match", () => {
    expect(scheduleRule({ kind: "days", days: [5, 1] })).toBe("FREQ=WEEKLY;BYDAY=MO,FR");
    expect(scheduleRule({ kind: "weekly", times: 3 })).toBe("FREQ=DAILY");
  });
});

describe("goal progress", () => {
  it("follows a number, up or down", () => {
    expect(goalProgress({ measure: { start: 0, target: 5000 }, current: 1250, milestones: [], tasks: [] })).toBeCloseTo(0.25);
    expect(goalProgress({ measure: { start: 82, target: 75 }, current: 78.5, milestones: [], tasks: [] })).toBeCloseTo(0.5);
    expect(goalProgress({ measure: { start: 0, target: 10 }, current: 14, milestones: [], tasks: [] })).toBe(1);
    expect(goalProgress({ measure: { start: 0, target: 10 }, current: null, milestones: [], tasks: [] })).toBe(0);
  });
  it("otherwise counts milestones and linked tasks", () => {
    expect(goalProgress({ milestones: [{ done: true }, { done: false }], tasks: [{ done: true }, { done: true }], measure: null })).toBe(0.75);
    expect(goalProgress({ milestones: [], tasks: [] })).toBeNull();
  });
  it("says whether it's keeping pace", () => {
    expect(goalPace(0.5, "2026-01-01", "2026-12-31", "2026-07-01")).toBe("on_track");
    expect(goalPace(0.2, "2026-01-01", "2026-12-31", "2026-07-01")).toBe("behind");
    expect(goalPace(0.8, "2026-01-01", "2026-12-31", "2026-07-01")).toBe("ahead");
    expect(goalPace(0.8, "2026-01-01", "2026-06-30", "2026-07-01")).toBe("overdue");
    expect(goalPace(null, "2026-01-01", "2026-12-31", "2026-07-01")).toBeNull();
    expect(goalPace(0.5, "2026-01-01", null, "2026-07-01")).toBeNull();
  });
});
