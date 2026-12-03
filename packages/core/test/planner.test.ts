import { describe, expect, it } from "vitest";
import { planDay, type PlannerTask } from "../src/planner";

const at = (h: number, m = 0) => new Date(2026, 11, 1, h, m);
const opts = { now: at(8), windowStart: at(8), windowEnd: at(18), breakMinutes: 10, bufferMinutes: 10, load: 0.75 };

const task = (id: string, extra: Partial<PlannerTask> = {}): PlannerTask => ({
  id,
  title: id,
  priority: 0,
  dueAt: null,
  estimateMinutes: 60,
  ...extra,
});

describe("planDay", () => {
  it("never overlaps fixed events or their buffers", () => {
    const plan = planDay(
      [task("a"), task("b"), task("c")],
      [{ start: at(9), end: at(10) }, { start: at(12), end: at(13) }],
      opts,
    );
    for (const b of plan.blocks) {
      for (const [s, e] of [[at(8, 50), at(10, 10)], [at(11, 50), at(13, 10)]] as const) {
        expect(b.end <= s || b.start >= e).toBe(true);
      }
    }
  });

  it("leaves part of the day open instead of filling it", () => {
    const tasks = Array.from({ length: 20 }, (_, i) => task(`t${i}`));
    const plan = planDay(tasks, [], opts);
    expect(plan.plannedMinutes).toBeLessThanOrEqual(plan.freeMinutes * 0.75);
    expect(plan.unplanned.length).toBeGreaterThan(0);
    expect(plan.openMinutes).toBeGreaterThan(0);
  });

  it("puts overdue and high-priority work first, with a reason", () => {
    const plan = planDay(
      [task("later", { priority: 1 }), task("overdue", { dueAt: at(-30) }), task("high", { priority: 3 })],
      [],
      opts,
    );
    expect(plan.blocks[0]!.taskId).toBe("overdue");
    expect(plan.blocks[0]!.reason).toMatch(/overdue/i);
    expect(plan.blocks[1]!.taskId).toBe("high");
  });

  it("splits long tasks into focus blocks with breaks between", () => {
    const plan = planDay([task("thesis", { estimateMinutes: 180 })], [], { ...opts, focusBlockMinutes: 90 });
    const parts = plan.blocks.filter((b) => b.taskId === "thesis");
    expect(parts).toHaveLength(2);
    expect(parts[1]!.start.getTime() - parts[0]!.end.getTime()).toBeGreaterThanOrEqual(10 * 60_000);
  });

  it("does not plan in the past", () => {
    const plan = planDay([task("a")], [], { ...opts, now: at(14, 2) });
    expect(plan.blocks[0]!.start.getTime()).toBeGreaterThanOrEqual(at(14, 5).getTime());
  });

  it("assumes 30 minutes when there's no estimate and says so", () => {
    const plan = planDay([task("a", { estimateMinutes: null })], [], opts);
    expect(plan.blocks[0]!.estimated).toBe(true);
    expect(plan.blocks[0]!.end.getTime() - plan.blocks[0]!.start.getTime()).toBe(30 * 60_000);
  });
});
