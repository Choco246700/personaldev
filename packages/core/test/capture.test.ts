import { describe, expect, it } from "vitest";
import { parseCapture } from "../src/capture";

// Tuesday 1 December 2026, 10:00 local
const tue = new Date(2026, 11, 1, 10, 0);
const fri = new Date(2026, 11, 4, 10, 0);
const ymd = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

describe("parseCapture", () => {
  it("asks which Thursday when 'next Thursday' could mean this week", () => {
    const r = parseCapture("Remind me to submit my assignment next Thursday", { now: tue });
    expect(r.remind).toBe(true);
    expect(r.title).toBe("Submit my assignment");
    expect(r.kind).toBe("task");
    expect(r.ambiguities).toHaveLength(1);
    const [a] = r.ambiguities;
    expect(a!.id).toBe("weekday");
    expect(a!.options.map((o) => ymd(o.when.start))).toEqual(["2026-12-3", "2026-12-10"]);
    expect(r.when?.hasTime).toBe(false);
  });

  it("does not ask when 'next Thursday' can only mean next week", () => {
    const r = parseCapture("Submit report next Thursday", { now: fri });
    expect(r.ambiguities).toHaveLength(0);
    expect(ymd(r.when!.start)).toBe("2026-12-10");
  });

  it("asks morning or evening for a bare hour", () => {
    const r = parseCapture("Call mum tomorrow at 7", { now: tue });
    expect(r.title).toBe("Call mum");
    const a = r.ambiguities.find((x) => x.id === "meridiem");
    expect(a).toBeDefined();
    expect(a!.options.map((o) => o.when.start.getHours())).toEqual([7, 19]);
    expect(ymd(r.when!.start)).toBe("2026-12-2");
  });

  it("accepts explicit times without asking", () => {
    const r = parseCapture("Dentist appointment friday 3pm", { now: tue });
    expect(r.ambiguities).toHaveLength(0);
    expect(r.kind).toBe("event");
    expect(r.title).toBe("Dentist appointment");
    expect(r.when!.start.getHours()).toBe(15);
    expect(ymd(r.when!.start)).toBe("2026-12-4");
  });

  it("treats 24-hour times as unambiguous", () => {
    const r = parseCapture("Standup tomorrow at 09:30", { now: tue });
    expect(r.ambiguities).toHaveLength(0);
    expect(r.when!.start.getHours()).toBe(9);
    expect(r.when!.start.getMinutes()).toBe(30);
  });

  it("creates an event with an end for time ranges", () => {
    const r = parseCapture("Team meeting tomorrow 2pm-3pm", { now: tue });
    expect(r.kind).toBe("event");
    expect(r.when!.start.getHours()).toBe(14);
    expect(r.when!.end!.getHours()).toBe(15);
  });

  it("asks about day/month order for numeric dates", () => {
    const r = parseCapture("Pay rent 03/04", { now: tue, dateOrder: "DMY" });
    const a = r.ambiguities.find((x) => x.id === "numeric-date");
    expect(a).toBeDefined();
    expect(ymd(a!.options[0]!.when.start)).toBe("2027-4-3");
    expect(ymd(a!.options[1]!.when.start)).toBe("2027-3-4");
    expect(r.title).toBe("Pay rent");
  });

  it("extracts tags, priority and duration and leaves number ranges alone", () => {
    const r = parseCapture("Read chapter 4-6 #school p1 for 45m", { now: tue });
    expect(r.title).toBe("Read chapter 4-6");
    expect(r.tags).toEqual(["school"]);
    expect(r.priority).toBe(3);
    expect(r.estimateMinutes).toBe(45);
    expect(r.when).toBeNull();
  });

  it("understands weekly recurrence on several days", () => {
    const r = parseCapture("Gym every monday and wednesday at 6am", { now: tue });
    expect(r.recurrence).toBe("FREQ=WEEKLY;BYDAY=MO,WE");
    expect(r.recurrenceLabel).toBe("Every Monday and Wednesday");
    expect(r.title).toBe("Gym");
    expect(ymd(r.when!.start)).toBe("2026-12-2");
    expect(r.when!.start.getHours()).toBe(6);
  });

  it("understands daily recurrence without a date", () => {
    const r = parseCapture("Drink water daily", { now: tue });
    expect(r.recurrence).toBe("FREQ=DAILY");
    expect(r.title).toBe("Drink water");
    expect(ymd(r.when!.start)).toBe("2026-12-1");
  });

  it("captures notes with a prefix", () => {
    const r = parseCapture("idea: app for tracking water", { now: tue });
    expect(r.kind).toBe("note");
    expect(r.title).toBe("App for tracking water");
  });

  it("keeps preparation work as a task", () => {
    const r = parseCapture("Prepare for the examination next Friday", { now: tue });
    expect(r.kind).toBe("task");
    expect(r.title).toBe("Prepare for the examination");
    expect(r.ambiguities[0]!.options.map((o) => ymd(o.when.start))).toEqual(["2026-12-4", "2026-12-11"]);
  });

  it("reports token spans that point at the original text", () => {
    const input = "Buy milk tomorrow #home";
    const r = parseCapture(input, { now: tue });
    const pieces = r.tokens.map((t) => [t.type, input.slice(t.start, t.end)]);
    expect(pieces).toContainEqual(["date", "tomorrow"]);
    expect(pieces).toContainEqual(["tag", "#home"]);
  });
});
