import { describe, expect, it } from "vitest";
import { pick, type Screened } from "../src/teacher/sample";
import { select } from "../src/teacher/select";

const s = (i: number, disagree: boolean): Screened => ({
  file: `g${i}.json`,
  at: i,
  hardPick: "a",
  x3Pick: disagree ? "b" : "a",
  disagree,
});

describe("teacher sample", () => {
  it("picks the same items for the same seed, without repeats", () => {
    const items = Array.from({ length: 50 }, (_, i) => i);
    const a = pick(items, 10, "seed");
    expect(pick(items, 10, "seed")).toEqual(a);
    expect(new Set(a).size).toBe(10);
    expect(pick(items, 10, "other")).not.toEqual(a);
  });

  it("takes up to half the sample from Hard vs 3x Hard disagreements", () => {
    const screened = [
      ...Array.from({ length: 30 }, (_, i) => s(i, true)),
      ...Array.from({ length: 70 }, (_, i) => s(100 + i, false)),
    ];
    const chosen = select(screened, 20);
    expect(chosen).toHaveLength(20);
    expect(chosen.filter((c) => c.disagree)).toHaveLength(10);
  });

  it("takes every disagreement when there are fewer than half", () => {
    const screened = [
      s(1, true),
      s(2, true),
      ...Array.from({ length: 40 }, (_, i) => s(10 + i, false)),
    ];
    const chosen = select(screened, 20);
    expect(chosen.filter((c) => c.disagree)).toHaveLength(2);
    expect(chosen).toHaveLength(20);
  });
});
