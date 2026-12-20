import { describe, expect, it } from "vitest";
import { pick, type Screened } from "../src/teacher/sample";
import type { Label } from "../src/teacher/label";
import { select } from "../src/teacher/select";
import { vote } from "../src/teacher/vote";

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

describe("teacher vote (3-seed relabel, Dec 20)", () => {
  const lab = (pick: string, visits: number): Label => ({
    file: "g.json",
    at: 3,
    player: "P1",
    ms: 1,
    deepPick: pick,
    hardPick: "a",
    x3Pick: "a",
    moves: [
      {
        key: "a",
        label: "a",
        visits: pick === "a" ? visits : 10,
        mean: pick === "a" ? 0.5 : 0.1,
      },
      {
        key: "b",
        label: "b",
        visits: pick === "b" ? visits : 10,
        mean: pick === "b" ? 0.4 : 0.2,
      },
    ],
  });

  it("keeps the move 2 of 3 seeds agree on, averaging their visits and values", () => {
    const v = vote([lab("a", 100), lab("b", 90), lab("a", 80)]);
    expect(v?.deepPick).toBe("a");
    expect(v?.agree).toBe(2);
    expect(v?.seeds).toBe(3);
    expect(v?.moves.find((m) => m.key === "a")?.visits).toBe(90);
    expect(v?.moves.find((m) => m.key === "a")?.mean).toBeCloseTo(0.5);
  });

  it("drops a decision where every seed picks a different move", () => {
    expect(vote([lab("a", 100), lab("b", 90)])).toBeNull();
  });
});
