import { type Action, getLegalActions } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { pushesIntoCounter } from "../cardRules";
import { add, ofCard, position, real, WRANGLER } from "../testkit/wrangler";
import { LANDING, wranglerV2Verdict } from "../wranglerPlanV2";

/** P1 (the bot) in zone 3 with a Landing and a monster card; P2's `top` in zone 3, nothing to counter with. */
function board(top = "EBP01-001", own = "EBP01-010") {
  const { state, p1, p2 } = position([LANDING, "EBP01-008"], 3, 3);
  p1.invadingMonsterZone = [add(state, real(own), "P1")];
  p2.invadingMonsterZone = [add(state, real(top), "P2")];
  const legal = getLegalActions(state, "P1");
  const landings = legal.filter(
    (a) => a.type === "activateStrategy" && ofCard(state, p1, a) === LANDING,
  );
  const look = (options: Record<string, boolean> = {}) =>
    wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, options)
      .pruned ?? new Set<Action>();
  return { state, legal, landings, look };
}

describe("#796 (R-115): Godzilla Landing isn't a way to cycle the hand (5.13.1, 7.4.3)", () => {
  it("a Landing push with no counter after it this turn is removed; with the switch off it isn't", () => {
    const { state, legal, landings, look } = board();
    expect(landings.length).toBeGreaterThan(0);
    // The premise: card rule 42 finds these pushes idle.
    const { idle } = pushesIntoCounter(state, legal, "P1");
    for (const a of landings) expect(idle).toContain(a);
    const on = look();
    for (const a of landings) expect(on.has(a)).toBe(true);
    const off = look({ noIdlePush: false });
    for (const a of landings) expect(off.has(a)).toBe(false);
  });

  it("against Monster X it stays while #733's push rule is on", () => {
    const { landings, look } = board("EBP04-031");
    const on = look({ pushMonsterX: true });
    for (const a of landings) expect(on.has(a)).toBe(false);
  });
});
