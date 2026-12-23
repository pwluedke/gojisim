import { type Action, getLegalActions } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { add, ofCard, position, real, WRANGLER } from "../testkit/wrangler";
import { wranglerV2Verdict } from "../wranglerPlanV2";

/** Godzilla (2004) EBP01-008: the monster card plan v2.3 keeps. */
const G2004 = "EBP01-008";

/** P1 (the bot, Wrangler) in zone 1 on `turn` with `hand`; P2 in zone 1. */
function board(hand: string[], turn = 1, gam = false) {
  const { state, p1 } = position(hand, 1, 1, turn);
  // Godzilla Against Mechagodzilla EBP01-073 at rank 1: a battle card playable now (8.2.1).
  // It needs monster cards in the discard pile to put under it.
  if (gam) {
    p1.hand.push(add(state, { ...real("EBP01-073"), rank: 1 }, "P1"));
    for (let i = 0; i < 8; i++)
      p1.discard.push(add(state, real("EBP01-002"), "P1"));
  }
  p1.invadingMonsterZone = [add(state, real("EBP01-002"), "P1")];
  p1.rage = 0;
  const legal = getLegalActions(state, "P1");
  const look = (on = true) => {
    const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
      openingDig: on,
    });
    return { ...v, pruned: v.pruned ?? new Set<Action>() };
  };
  const of = (t: Action["type"]) => legal.filter((a) => a.type === t);
  return { state, p1, look, of };
}

describe("#788 (R-112): on the Wrangler's first turn with no battle card to play, its monster cards go to rage (3.4.5)", () => {
  it("rage discards are freed, Godzilla (2004) included, and passing waits", () => {
    const { state, p1, look, of } = board([G2004, G2004, "EBP01-015"]);
    expect(of("playBattle")).toHaveLength(0);
    const v = look();
    const rages = of("gainRage");
    expect(rages.some((a) => ofCard(state, p1, a) === G2004)).toBe(true);
    for (const a of rages) {
      expect(v.rescued.has(a)).toBe(true);
      expect(v.against.has(a)).toBe(false);
      expect(v.pruned.has(a)).toBe(false);
    }
    for (const a of of("pass")) expect(v.pruned.has(a)).toBe(true);
    // Switch off: plan v2.3 argues against raging Godzilla (2004) again.
    const off = look(false);
    expect(
      rages
        .filter((a) => ofCard(state, p1, a) === G2004)
        .every((a) => off.against.has(a) || off.pruned.has(a)),
    ).toBe(true);
  });

  it("stays out with a battle card to play, and after the first turn", () => {
    const withCard = board([G2004, "EBP01-015"], 1, true);
    expect(withCard.of("playBattle").length).toBeGreaterThan(0);
    for (const b of [withCard, board([G2004, "EBP01-015"], 3)]) {
      const on = b.look();
      const off = b.look(false);
      for (const a of [...b.of("pass"), ...b.of("gainRage")]) {
        expect(on.pruned.has(a)).toBe(off.pruned.has(a));
        expect(on.against.has(a)).toBe(off.against.has(a));
        expect(on.rescued.has(a)).toBe(off.rescued.has(a));
      }
    }
  });
});
