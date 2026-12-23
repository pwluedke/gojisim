import { type PlayerState } from "@gojisim/engine";
import { afterEach, describe, expect, it } from "vitest";
import { counters, setCounterProofCheck } from "./rules";
import { add, real, withGodzilla1995 } from "./testkit/cardRules";

/**
 * #803: Monster X EBP04-031 as the opponent's monster in their zone 1, no rage and no battle cards
 * of theirs (threat 0); `battles` battle cards in P1's zones (rank 1 each, Mothra Larva's color).
 */
function versusMonsterX(battles: number) {
  const { state, p1 } = withGodzilla1995();
  const opp = state.players[1] as PlayerState;
  opp.invadingMonsterZone.length = 0;
  opp.invadingMonsterZone.push(add(state, real("EBP04-031"), "P2"));
  opp.monsterPosition = 1;
  opp.rage = 0;
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    opp.zones[z] = [];
    p1.zones[z] = [];
  }
  for (let i = 0; i < battles; i++)
    p1.zones[(i + 1) as 1 | 2] = [[add(state, real("ESD01-008"), "P1")]];
  return state;
}

describe("#803 (`counterProofCheck`): the counter check honors counter-proof monsters (E13)", () => {
  afterEach(() => setCounterProofCheck(true));

  it("Monster X EBP04-031 can't be countered while you have 1 or fewer battle cards in your zones: 0 counter power against its 0 threat isn't a counter (7.4.3, E13); with 2 it is", () => {
    // The study record kggb-vs-monsterx-paul/game-1 (turn 3): no battle card, threat 0 vs 0.
    expect(counters(versusMonsterX(0), "P1")).toBe(false);
    expect(counters(versusMonsterX(1), "P1")).toBe(false);
    // The Monster X guide: "with 2 or more, they counter a 0-threat Monster X".
    expect(counters(versusMonsterX(2), "P1")).toBe(true);
  });

  it("switch off (the control): power at least threat is a counter, as before", () => {
    setCounterProofCheck(false);
    expect(counters(versusMonsterX(0), "P1")).toBe(true);
  });
});
