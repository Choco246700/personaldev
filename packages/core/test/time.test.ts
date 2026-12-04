import { describe, expect, it } from "vitest";
import { occurrencesBetween } from "../src/recurrence";
import { atTimeIn, dayRangeIn, fromWallClock, wallClock, quietUntil } from "../src/time";

describe("time zones", () => {
  it("finds the user's day boundaries regardless of server zone", () => {
    const instant = new Date("2026-12-03T23:30:00Z"); // already 4 Dec in Tokyo
    const [start, end] = dayRangeIn(instant, "Asia/Tokyo");
    expect(start.toISOString()).toBe("2026-12-03T15:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-04T15:00:00.000Z");
    const [accra] = dayRangeIn(instant, "Africa/Accra");
    expect(accra.toISOString()).toBe("2026-12-03T00:00:00.000Z");
  });

  it("round-trips wall clock fields across DST", () => {
    const d = fromWallClock({ year: 2026, month: 3, day: 29, hour: 9 }, "Europe/London"); // BST started
    expect(d.toISOString()).toBe("2026-03-29T08:00:00.000Z");
    expect(wallClock(d, "Europe/London").hour).toBe(9);
  });

  it("resolves HH:MM on a given day", () => {
    expect(atTimeIn(new Date("2026-12-03T10:00:00Z"), "07:30", "America/New_York").toISOString()).toBe(
      "2026-12-03T12:30:00.000Z",
    );
  });

  it("keeps recurring events on the same wall-clock time through DST", () => {
    const anchor = fromWallClock({ year: 2026, month: 3, day: 23, hour: 9 }, "Europe/London"); // Mon, GMT
    const occ = occurrencesBetween("FREQ=WEEKLY", anchor, anchor, new Date("2026-04-07T00:00:00Z"), "Europe/London");
    expect(occ.map((d) => d.toISOString())).toEqual([
      "2026-03-23T09:00:00.000Z",
      "2026-03-30T08:00:00.000Z",
      "2026-04-06T08:00:00.000Z",
    ]);
  });
});

describe("quietUntil", () => {
  const at = (iso: string) => new Date(iso);
  it("handles windows that wrap past midnight", () => {
    // Accra is UTC+0.
    expect(quietUntil(at("2026-12-03T23:10:00Z"), "Africa/Accra", "22:30", "06:30")?.toISOString()).toBe("2026-12-04T06:30:00.000Z");
    expect(quietUntil(at("2026-12-04T03:00:00Z"), "Africa/Accra", "22:30", "06:30")?.toISOString()).toBe("2026-12-04T06:30:00.000Z");
    expect(quietUntil(at("2026-12-04T06:30:00Z"), "Africa/Accra", "22:30", "06:30")).toBeNull();
    expect(quietUntil(at("2026-12-04T12:00:00Z"), "Africa/Accra", "22:30", "06:30")).toBeNull();
  });
  it("handles same-day windows, zones and no quiet hours", () => {
    expect(quietUntil(at("2026-12-04T13:30:00Z"), "Africa/Accra", "13:00", "14:00")?.toISOString()).toBe("2026-12-04T14:00:00.000Z");
    // 23:30 in New York (UTC-5) is 04:30 UTC the next day; quiet ends 07:00 New York = 12:00 UTC.
    expect(quietUntil(at("2026-12-05T04:30:00Z"), "America/New_York", "22:00", "07:00")?.toISOString()).toBe("2026-12-05T12:00:00.000Z");
    expect(quietUntil(at("2026-12-04T03:00:00Z"), "Africa/Accra", null, null)).toBeNull();
  });
});
