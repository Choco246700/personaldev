import { describe, expect, it } from "vitest";
import { goalPatch, habitPatch, milestonePatch } from "../src/habits";
import { billPatch, transactionPatch } from "../src/money";
import { areaPatch, eventPatch, notePatch, taskPatch } from "../src/schemas";

describe("patch schemas", () => {
  it("leave out what wasn't sent, instead of filling in defaults", () => {
    expect(notePatch.parse({ pinned: true })).toEqual({ pinned: true });
    expect(taskPatch.parse({ priority: 2 })).toEqual({ priority: 2 });
    expect(areaPatch.parse({ name: "Home" })).toEqual({ name: "Home" });
    expect(eventPatch.parse({ title: "Dinner" })).toEqual({ title: "Dinner" });
    expect(billPatch.parse({ title: "Rent" })).toEqual({ title: "Rent" });
    expect(transactionPatch.parse({ title: "Lunch" })).toEqual({ title: "Lunch" });
    expect(habitPatch.parse({ title: "Read" })).toEqual({ title: "Read" });
    expect(goalPatch.parse({ title: "Run 10k" })).toEqual({ title: "Run 10k" });
    expect(milestonePatch.parse({ title: "5k" })).toEqual({ title: "5k" });
  });

  it("still validate what was sent", () => {
    expect(() => taskPatch.parse({ priority: 9 })).toThrow();
    expect(() => areaPatch.parse({ color: "blue" })).toThrow();
    expect(notePatch.parse({ tags: ["a"], areaId: null })).toEqual({ tags: ["a"], areaId: null });
  });
});
