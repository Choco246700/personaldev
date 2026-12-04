import { describe, expect, it } from "vitest";
import { CANONICAL_SUNRISE, CANONICAL_SUNSET, WARP_SOURCE, bodyAt, skyAt, warpHour } from "../src/sky";
import { coarsePlace, placeForZone, sunHours, sunTimes } from "../src/sun";

const utcHour = (d: Date | null) => (d ? d.getUTCHours() + d.getUTCMinutes() / 60 : NaN);
const near = (actual: number, expected: number, minutes = 3) => expect(Math.abs(actual - expected) * 60).toBeLessThan(minutes);

describe("sunTimes", () => {
  // Published times (timeanddate.com), converted to UTC.
  it("London, midsummer 2024: 04:43 and 21:21 BST", () => {
    const t = sunTimes(new Date("2024-06-21T12:00:00Z"), { lat: 51.5074, lon: -0.1278 });
    near(utcHour(t.sunrise), 3 + 43 / 60);
    near(utcHour(t.sunset), 20 + 21 / 60);
    expect(t.polar).toBeNull();
  });

  it("New York, midwinter 2024: 07:16 and 16:32 EST", () => {
    const t = sunTimes(new Date("2024-12-21T17:00:00Z"), { lat: 40.7128, lon: -74.006 });
    near(utcHour(t.sunrise), 12 + 16 / 60);
    near(utcHour(t.sunset), 21 + 32 / 60);
  });

  it("Accra, 4 December 2026: about 05:52 and 17:44", () => {
    const t = sunTimes(new Date("2026-12-04T12:00:00Z"), { lat: 5.6037, lon: -0.187 });
    near(utcHour(t.sunrise), 5 + 52 / 60, 5);
    near(utcHour(t.sunset), 17 + 44 / 60, 5);
    expect(t.dawn!.getTime()).toBeLessThan(t.sunrise!.getTime());
    expect(t.dusk!.getTime()).toBeGreaterThan(t.sunset!.getTime());
  });

  it("reports polar day and polar night above the Arctic Circle", () => {
    const tromso = { lat: 69.65, lon: 18.96 };
    expect(sunTimes(new Date("2024-06-21T12:00:00Z"), tromso)).toMatchObject({ sunrise: null, sunset: null, polar: "day" });
    expect(sunTimes(new Date("2024-12-21T12:00:00Z"), tromso)).toMatchObject({ sunrise: null, sunset: null, polar: "night" });
  });
});

describe("sunHours", () => {
  const utc = (d: Date) => d.getUTCHours() + d.getUTCMinutes() / 60;
  it("gives the day's times on the clock it's given", () => {
    const h = sunHours(new Date("2024-06-21T08:00:00Z"), { lat: 51.5074, lon: -0.1278 }, utc);
    near(h.sunrise, 3 + 43 / 60);
    near(h.sunset, 20 + 21 / 60);
  });
  it("keeps the sky moving through polar day and night", () => {
    const day = sunHours(new Date("2024-06-21T12:00:00Z"), { lat: 69.65, lon: 18.96 }, utc);
    expect(day.sunset - day.sunrise).toBeCloseTo(23.5);
    const night = sunHours(new Date("2024-12-21T12:00:00Z"), { lat: 69.65, lon: 18.96 }, utc);
    expect(night.sunset - night.sunrise).toBeCloseTo(0.5);
  });
});

describe("places", () => {
  it("knows a time zone's city, including legacy names", () => {
    expect(placeForZone("Africa/Accra")).toEqual({ lat: 5.5, lon: -0.2 });
    expect(placeForZone("Asia/Calcutta")).toEqual(placeForZone("Asia/Kolkata"));
    expect(placeForZone("UTC")).toBeNull();
    expect(placeForZone(undefined)).toBeNull();
  });
  it("coarsens a precise location to about a kilometre", () => {
    expect(coarsePlace({ lat: 5.603716, lon: -0.186964 })).toEqual({ lat: 5.6, lon: -0.19 });
  });
});

describe("warpHour", () => {
  it("is the identity on the canonical day", () => {
    for (let h = 0; h < 24; h += 0.25) expect(warpHour(h, CANONICAL_SUNRISE, CANONICAL_SUNSET)).toBeCloseTo(h, 9);
  });
  it("puts real sunrise and sunset on the canonical ones", () => {
    expect(warpHour(8.1, 8.1, 15.9)).toBeCloseTo(CANONICAL_SUNRISE);
    expect(warpHour(15.9, 8.1, 15.9)).toBeCloseTo(CANONICAL_SUNSET);
    expect(warpHour(3.8, 3.8, 20.4)).toBeCloseTo(CANONICAL_SUNRISE);
  });
  it("never runs backwards through the day", () => {
    for (const [sr, ss] of [[8.1, 15.9], [3.7, 21.4], [5.9, 17.7], [0.4, 23.6], [11.8, 12.3]] as const) {
      let prev = -1;
      for (let k = 0; k < 24 * 8; k++) {
        const h = sr - 1.5 + k / 8; // start just before dawn so the canonical value only grows
        const c = warpHour(h, sr, ss);
        const unwrapped = c < prev - 12 ? c + 24 : c;
        expect(unwrapped).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = unwrapped;
      }
    }
  });
  it("matches the source text the pre-hydration script runs", () => {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const fromSource = new Function(`return (${WARP_SOURCE})`)() as typeof warpHour;
    for (const [sr, ss] of [[6, 18.25], [8.1, 15.9], [3.7, 21.4], [22.5, 9]] as const) {
      for (let h = 0; h < 24; h += 0.37) expect(fromSource(h, sr, ss)).toBeCloseTo(warpHour(h, sr, ss), 9);
    }
  });
});

describe("the sky on a real day", () => {
  it("is dusk in London at 16:30 in December, when the canonical day would still be bright", () => {
    const ldn = { sunrise: 8.05, sunset: 15.85 };
    expect(skyAt(16.5, ldn).phase).not.toBe("day");
    expect(skyAt(16.5).phase).toBe("day");
    expect(skyAt(12, ldn).phase).toBe("day");
  });
  it("is still light in the evening of a Northern summer", () => {
    const summer = { sunrise: 3.75, sunset: 21.35 };
    expect(skyAt(20, summer).dark).toBe(false);
    expect(skyAt(21, summer).phase).toBe("golden");
    expect(skyAt(21).phase).toBe("night");
  });
  it("places the body correctly when the times cross midnight", () => {
    expect(bodyAt(12, 22, 10)).toMatchObject({ kind: "moon" });
    expect(bodyAt(4, 22, 10).kind).toBe("sun");
    expect(bodyAt(4, 22, 10).x).toBeCloseTo(0.5);
  });
});
