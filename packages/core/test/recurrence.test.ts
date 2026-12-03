import { describe, expect, it } from "vitest";
import { describeRule, nextOccurrence, occurrencesBetween } from "../src/recurrence";

describe("recurrence", () => {
  it("expands weekly rules in local time", () => {
    const anchor = new Date(2026, 11, 7, 9, 0); // Monday 9:00
    const occ = occurrencesBetween("FREQ=WEEKLY;BYDAY=MO,WE", anchor, new Date(2026, 11, 7), new Date(2026, 11, 20));
    expect(occ.map((d) => `${d.getDate()} ${d.getHours()}`)).toEqual(["7 9", "9 9", "14 9", "16 9"]);
  });

  it("finds the next occurrence", () => {
    const anchor = new Date(2026, 0, 31, 8, 0);
    const n = nextOccurrence("FREQ=DAILY", anchor, new Date(2026, 0, 31, 8, 0));
    expect(n?.getDate()).toBe(1);
    expect(n?.getMonth()).toBe(1);
  });

  it("describes rules in plain words", () => {
    expect(describeRule("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR")).toBe("Every weekday");
    expect(describeRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=FR")).toBe("Every other Friday");
    expect(describeRule("FREQ=MONTHLY")).toBe("Every month");
    expect(describeRule(null)).toBeNull();
  });
});
