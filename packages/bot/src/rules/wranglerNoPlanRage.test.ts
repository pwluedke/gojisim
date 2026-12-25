import { type Action, getLegalActions } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { add, ofCard, position, real, WRANGLER } from "../testkit/wrangler";
import { wranglerV2Verdict } from "../wranglerPlanV2";

const G2001 = "EBP03-004";
const G2004 = "EBP01-008";
/** Ian's turn 4 hand (#841): two Godzilla (2001), Godzilla (2023), two Godzilla's Bite, Godzilla (2026), Godzilla (2004). */
const IANS_HAND = [
  G2001,
  "EBP01-009",
  G2001,
  "EPR-005",
  "EPR-005",
  "ESD03-005",
  G2004,
];

/** The bot (P1, Wrangler) in the mirror, in zone 1 on `turn`, at 0 rage. */
function board(hand: string[], turn = 4) {
  const { state, p1, p2 } = position(hand, 1, 1, turn);
  p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
  p2.invadingMonsterZone = [add(state, real("EBP01-001"), "P2")];
  p1.rage = 0;
  const legal = getLegalActions(state, "P1");
  const look = (noPlanRage = true) => {
    const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, WRANGLER, {
      noPlanRage,
    });
    return { ...v, pruned: v.pruned ?? new Set<Action>() };
  };
  const of = (t: Action["type"]) => legal.filter((a) => a.type === t);
  const card = (a: Action) => ofCard(state, p1, a);
  return { look, of, card };
}

describe("#841 (R-128, Ian's Wrangler mirror, turn 4): with no battle card to play, spare monster cards go to rage after the first turn (3.4.5)", () => {
  it("Ian's hand: Godzilla (2023) and Godzilla (2026) rages are freed and passing waits; Godzilla (2004) and Godzilla (2001) stay held; off, conserve rage frees the pass", () => {
    const { look, of, card } = board(IANS_HAND);
    expect(of("playBattle")).toHaveLength(0);
    const v = look();
    for (const a of of("gainRage")) {
      const n = card(a);
      if (n === "EBP01-009" || n === "ESD03-005") {
        expect(v.rescued.has(a)).toBe(true);
        expect(v.pruned.has(a) || v.against.has(a)).toBe(false);
      }
      if (n === G2004 || n === G2001)
        expect(v.pruned.has(a) || v.against.has(a)).toBe(true);
    }
    for (const a of of("pass")) expect(v.pruned.has(a)).toBe(true);
    const off = look(false);
    for (const a of of("pass")) expect(off.pruned.has(a)).toBe(false);
  });

  it("with only held monster cards left, passing is allowed", () => {
    const { look, of } = board([G2004, G2001, "EPR-005"]);
    const v = look();
    for (const a of of("pass")) expect(v.pruned.has(a)).toBe(false);
  });

  it("stays out on the bot's first turn (wranglerDigSpend's)", () => {
    const first = board(IANS_HAND, 2);
    const on = first.look();
    const off = first.look(false);
    for (const a of [...first.of("pass"), ...first.of("gainRage")]) {
      expect(on.pruned.has(a)).toBe(off.pruned.has(a));
      expect(on.rescued.has(a)).toBe(off.rescued.has(a));
    }
  });
});
