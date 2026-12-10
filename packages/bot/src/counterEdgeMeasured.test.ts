import { counterPowerOf, getThreat, type PlayerState } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import {
  COUNTER_EDGE_SCALE,
  COUNTER_EDGE_SCALE_MEASURED,
  features,
} from "./evaluate";
import { SWITCH_DEFAULTS } from "./switches/settings";
import { add, position, real } from "./testkit/wrangler";

describe("#517 (R-59): the counterEdge scale measured from game records (7.4.3)", () => {
  it("the measured scale is 16,000, the old one 20,000, and the switch is on by default (shadow mode, decision 896; both measured anchors read worse)", () => {
    expect(COUNTER_EDGE_SCALE).toBe(20000);
    expect(COUNTER_EDGE_SCALE_MEASURED).toBe(16000);
    expect(SWITCH_DEFAULTS.counterEdgeMeasured).toBe(1);
  });

  it("the term is the margin (counter power minus their threat) over the scale, clamped to 1, mirrored for the other side", () => {
    const { state, p1 } = position([], 3, 3);
    // Two Kings of the Monsters (5,000 each) on P1's board.
    p1.zones[1] = [[add(state, real("EBP01-075"), "P1")]];
    p1.zones[2] = [[add(state, real("EBP01-075"), "P1")]];
    const p2 = state.players[1] as PlayerState;
    const edge = (who: PlayerState, them: PlayerState, scale: number) =>
      Math.max(
        -1,
        Math.min(
          1,
          (counterPowerOf(state, who) - getThreat(state, them.id)) / scale,
        ),
      );
    const expected = (scale: number) =>
      edge(p1, p2, scale) - edge(p2, p1, scale);
    expect(features(state, "P1").counterEdge).toBeCloseTo(expected(20000));
    expect(
      features(state, "P1", { counterEdgeMeasured: true }).counterEdge,
    ).toBeCloseTo(expected(16000));
    expect(
      features(state, "P2", { counterEdgeMeasured: true }).counterEdge,
    ).toBeCloseTo(-expected(16000));
  });
});
