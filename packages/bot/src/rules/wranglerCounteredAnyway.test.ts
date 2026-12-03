import {
  type Action,
  counterPowerOf,
  getLegalActions,
  getThreat,
  type PlayerState,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { add, position, real, WRANGLER } from "../testkit/wrangler";
import { wranglerV2Verdict } from "../wranglerPlanV2";

/**
 * P1 (the bot, Wrangler) in zone 4, a rank I monster on top, with `hand` and `rage`; P2 with
 * Kings of the Monsters (5,000 counter power each) in `p2Kings` of its zones 1, 2, 3 and 5.
 */
function board(hand: string[], rage: number, p2Kings: number) {
  const { state, p1, p2 } = position(hand, 4, 5, 9);
  p1.rage = rage;
  // A rank I Godzilla (1954) EBP01-001 on top: a low threat, as in the record's rank II.
  p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
  state.turnFlags = { ...state.turnFlags, invasionUsed: false };
  for (const z of ([1, 2, 3, 5] as const).slice(0, p2Kings))
    p2.zones[z] = [[add(state, real("EBP01-075"), "P2")]];
  const legal = getLegalActions(state, "P1");
  const verdict = (on: boolean) =>
    wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
      counteredAnyway: on,
    });
  return { state, p1, p2: p2 as PlayerState, legal, verdict };
}

const ofType = (legal: readonly Action[], ...types: Action["type"][]) =>
  legal.filter((a) => types.includes(a.type));

/** The rule left the verdict as it was (on and off give the same sets). */
function staysOut(b: ReturnType<typeof board>) {
  const on = b.verdict(true);
  const off = b.verdict(false);
  for (const a of b.legal) {
    expect(on.against.has(a)).toBe(off.against.has(a));
    expect(on.rescued.has(a)).toBe(off.rescued.has(a));
  }
}

describe("#457 (a tester's record b04f749e move 29): countered anyway, the turn moves forward (7.4.3)", () => {
  it("when their counter power is at least the highest threat the bot can reach, rage and pass are argued against and invasions are freed", () => {
    // One monster card to rage (Godzilla (1954) EBP01-002) and a GAM; their 4 Kings, 20,000.
    const b = board(["EBP01-002", "EBP01-073"], 0, 4);
    // The premise: even after raging its one monster card, the bot's threat stays under their
    // counter power (3.4.5: +5,000 a rage).
    expect(counterPowerOf(b.state, b.p2)).toBeGreaterThanOrEqual(
      getThreat(b.state, "P1") + 5000,
    );
    const invasions = ofType(b.legal, "invade");
    expect(invasions.length).toBeGreaterThan(0);
    const v = b.verdict(true);
    for (const a of ofType(b.legal, "gainRage", "pass"))
      expect(v.against.has(a)).toBe(true);
    for (const a of invasions) {
      expect(v.rescued.has(a)).toBe(true);
      expect(v.against.has(a)).toBe(false);
    }
  });

  it("stays out when a rage escapes the counter (their counter power is lower)", () => {
    staysOut(board(["EBP01-002", "EBP01-073"], 0, 1));
  });

  it("stays out when a rage discard would reach 3 rage with a King on the board or in hand (Kings in zones 1 to 5 can't be destroyed)", () => {
    staysOut(board(["EBP01-002", "EBP01-075"], 2, 4));
  });

  it("stays out when a rage discard would reach 2 rage with Despair in hand and a battle card of theirs to hit", () => {
    staysOut(board(["EBP01-002", "EBP02-018"], 1, 4));
  });

  it("stays out while a removal card (Heat Ray ESD01-016) could lower their counter power this turn", () => {
    staysOut(board(["EBP01-002", "ESD01-016"], 0, 4));
  });
});
