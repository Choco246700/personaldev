import { describe, expect, it } from "vitest";
import { mixColor, skyAt } from "../src/sky";

describe("skyAt", () => {
  it("is dark at night and light at noon", () => {
    expect(skyAt(22).dark).toBe(true);
    expect(skyAt(3).dark).toBe(true);
    expect(skyAt(12).dark).toBe(false);
  });

  it("puts the sun at the apex mid-day and the moon up at night", () => {
    const noon = skyAt(12.125);
    expect(noon.body.kind).toBe("sun");
    expect(noon.body.x).toBeCloseTo(0.5, 2);
    expect(noon.body.y).toBeCloseTo(1, 2);
    expect(skyAt(0).body.kind).toBe("moon");
  });

  it("shows stars only at night", () => {
    expect(skyAt(23).stars).toBe(1);
    expect(skyAt(13).stars).toBe(0);
  });

  it("produces valid colours across the whole day", () => {
    for (let h = 0; h < 24; h += 0.25) {
      const s = skyAt(h);
      for (const c of [s.zenith, s.mid, s.horizon, s.glow]) expect(c).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it("mixes colours at the endpoints exactly", () => {
    expect(mixColor("#3D6BFF", "#7B5CFF", 0)).toBe("#3D6BFF");
    expect(mixColor("#3D6BFF", "#7B5CFF", 1)).toBe("#7B5CFF");
  });
});

describe("contrast switch", () => {
  it("switches to night text only when the sky is too dark for ink", async () => {
    const { luminance } = await import("../src/sky");
    for (let h = 0; h < 24; h += 0.25) {
      const s = skyAt(h);
      const L = luminance(s.mid);
      const ratio = s.dark ? 1.05 / (L + 0.05) : (L + 0.05) / (luminance("#121833") + 0.05);
      expect(ratio, `hour ${h}`).toBeGreaterThanOrEqual(3.6);
    }
  });
});
