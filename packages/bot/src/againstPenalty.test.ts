import type { Action } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { applyAgainst, MX_PLAN_BIAS } from "./ismcts";
import { RULE_BONUS } from "./rules";

describe('#680 `againstPenalty`: how an "against" moves the root\'s priors', () => {
  const pass = { type: "pass", player: "P1" } as Action;
  const invade = {
    type: "invade",
    player: "P1",
    cardInstanceId: "c1",
  } as Action;
  const rage = {
    type: "gainRage",
    player: "P1",
    cardInstanceId: "c2",
  } as Action;
  const legal = [pass, invade, rage];
  const keyOf = (a: Action) => a.type;

  it("on: only the argued move gets a prior penalty; no other move gets a head start", () => {
    const favored = new Map<string, number>();
    const bonus = new Map<string, number>();
    applyAgainst(new Set([invade]), legal, keyOf, favored, bonus, true);
    expect(bonus.get("invade")).toBe(-RULE_BONUS);
    expect(bonus.has("pass")).toBe(false);
    expect(favored.size).toBe(0);
  });

  it("off: the old way, every other move gets the lasting head start", () => {
    const favored = new Map<string, number>();
    const bonus = new Map<string, number>();
    applyAgainst(new Set([invade]), legal, keyOf, favored, bonus, false);
    expect(favored.get("pass")).toBe(MX_PLAN_BIAS);
    expect(favored.get("gainRage")).toBe(MX_PLAN_BIAS);
    expect(favored.has("invade")).toBe(false);
    expect(bonus.size).toBe(0);
  });
});
