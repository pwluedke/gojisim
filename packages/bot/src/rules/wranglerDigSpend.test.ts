import { type Action, getLegalActions } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead } from "../cardRules";
import { add, ofCard, position, real, WRANGLER } from "../testkit/wrangler";
import { wranglerV2Verdict } from "../wranglerPlanV2";

const KING_OF_THE_MONSTERS = "EBP01-075";
const BITE = "EPR-005";
const FEST = "EBP01-015";
/** Ian's opening hand (#838): King of the Monsters, Godzilla's Bite and four monster cards. */
const IANS_HAND = [
  KING_OF_THE_MONSTERS,
  BITE,
  "EBP03-004",
  "ESD03-005",
  "ESD01-006",
  FEST,
];

/** The bot (P1, Wrangler) on its first turn in the Wrangler mirror (their monster a red Godzilla). */
function board(hand: string[], rage = 0, turn = 1) {
  const { state, p1, p2 } = position(hand, 1, 1, turn);
  p1.invadingMonsterZone = [add(state, real("EBP01-002"), "P1")];
  p2.invadingMonsterZone = [add(state, real("EBP01-002"), "P2")];
  p1.rage = rage;
  const legal = getLegalActions(state, "P1");
  const look = (digSpend = true) => {
    const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
      digSpend,
    });
    return { ...v, pruned: v.pruned ?? new Set<Action>() };
  };
  const of = (t: Action["type"]) => legal.filter((a) => a.type === t);
  return { state, p1, legal, look, of };
}

describe("#838 (R-126, Ian's Wrangler mirror): the opening dig spends a one-off strategy card and rages every monster card (3.4.5)", () => {
  it("Ian's hand: King of the Monsters isn't a playable battle card without a Landing, so the dig runs; Bite is freed past card rules 22 and 22b, every rage is freed and passing waits", () => {
    const { state, p1, legal, look, of } = board(IANS_HAND);
    expect(of("playBattle")).toHaveLength(0);
    const bites = of("activateStrategy").filter(
      (a) => ofCard(state, p1, a) === BITE,
    );
    expect(bites.length).toBeGreaterThan(0);
    // Card rules 22/22b remove Bite: on turn 1 it has nothing to hit.
    const dead = cardRulesDead(state, legal, "P1");
    for (const a of bites) expect(dead.has(a)).toBe(true);
    const v = look();
    for (const a of [...bites, ...of("gainRage")]) {
      expect(v.rescued.has(a)).toBe(true);
      expect(v.against.has(a)).toBe(false);
      expect(v.pruned.has(a)).toBe(false);
    }
    for (const a of of("pass")) expect(v.pruned.has(a)).toBe(true);
    // Switch off: Bite isn't freed.
    const off = look(false);
    for (const a of bites) expect(off.rescued.has(a)).toBe(false);
  });

  it("after three rages (King of the Monsters, Bite, Fest Godzilla left at 3 rage): conserve rage no longer keeps Fest Godzilla or frees the pass; off, it does", () => {
    const { state, p1, look, of } = board(
      [KING_OF_THE_MONSTERS, BITE, FEST],
      3,
    );
    const fest = of("gainRage").filter((a) => ofCard(state, p1, a) === FEST);
    expect(fest.length).toBeGreaterThan(0);
    const v = look();
    for (const a of fest) {
      expect(v.rescued.has(a)).toBe(true);
      expect(v.pruned.has(a) || v.against.has(a)).toBe(false);
    }
    for (const a of of("pass")) expect(v.rescued.has(a)).toBe(false);
    const off = look(false);
    expect(
      fest.every((a) => off.pruned.has(a) || off.against.has(a)) ||
        of("pass").some((a) => off.rescued.has(a)),
    ).toBe(true);
  });

  it("stays out after the first turn", () => {
    const later = board(IANS_HAND, 0, 3);
    const on = later.look();
    const off = later.look(false);
    for (const a of later.legal) {
      expect(on.rescued.has(a)).toBe(off.rescued.has(a));
      expect(on.pruned.has(a)).toBe(off.pruned.has(a));
    }
  });
});
