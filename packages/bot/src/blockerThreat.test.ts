import type { PlayerState, ZoneNumber } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { features, invasionThreat } from "./evaluate";
import { SWITCH_DEFAULTS } from "./switches/settings";
import { add, position, real } from "./testkit/wrangler";

/** P1 with a battle card in its zone 8; P2's monster in `oppAt` with `hand`. */
function board(oppAt: ZoneNumber, hand: string[] = []) {
  const { state, p1, p2 } = position([], 3, oppAt);
  p1.zones[8] = [[add(state, real("EBP01-075"), "P1")]];
  p2.hand = hand.map((n) => add(state, real(n), "P2"));
  return { state, p1, p2 };
}

describe("#516 (R-58): the blocker term scales with the attacker's real invasion threat (5.13.1.1.2)", () => {
  it("an invasion wins next turn from zone 7 or 8; from 6 with an icon of 2 (half without); 0.25 from 5; none further back", () => {
    const threat = (oppAt: ZoneNumber, hand: string[] = []) => {
      const { state, p2 } = board(oppAt, hand);
      return invasionThreat(state, p2 as PlayerState);
    };
    expect(threat(8)).toBe(1);
    expect(threat(7)).toBe(1);
    // King of the Monsters EBP01-075 has an invasion icon of 2; Godzilla (1954) EBP01-002 doesn't.
    expect(threat(6, ["EBP01-075"])).toBe(1);
    expect(threat(6, ["EBP01-002"])).toBe(0.5);
    expect(threat(5)).toBe(0.25);
    expect(threat(4)).toBe(0);
    expect(threat(1)).toBe(0);
  });

  it("with `blockerThreat` on, P1's zone 8 blocker counts their threat; off, a flat 1 as before", () => {
    const far = board(3);
    expect(features(far.state, "P1", { blockerThreat: true }).blocker).toBe(0);
    expect(features(far.state, "P1").blocker).toBe(1);
    const near = board(7);
    expect(features(near.state, "P1", { blockerThreat: true }).blocker).toBe(1);
    // From P2's side the same blocker counts against it, by the same amount.
    expect(features(near.state, "P2", { blockerThreat: true }).blocker).toBe(
      -1,
    );
  });

  it("the switch is on by default", () => {
    expect(SWITCH_DEFAULTS.blockerThreat).toBe(1);
  });
});
