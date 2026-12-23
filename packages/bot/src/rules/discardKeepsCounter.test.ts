import {
  type Action,
  advanceToDecision,
  applyAction,
  counterPowerOf,
  type GameState,
  getLegalActions,
  getThreat,
  type PlayerState,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead } from "../cardRules";
import { adder, real, STARTERS, toP1Turn } from "../testkit/cards";

const ORGA = "EBP01-047";
const BATTRA_LARVA = "ESD02-008";
const FLYING_FORM = "EBP01-054";
const AGGREGATE_FORM = "EBP01-049";

/**
 * P1's turn: P1 has a 2,000 battle card on its board and plays Orga EBP01-047, whose enter draws
 * (a Destoroyah Flying Form, put on top of the deck) and then discards a card from P1's hand
 * (5.7.1). Their monster is in zone 3, so a battle card above rank III can't be played (8.2.1).
 */
function discardPick(hand: string[]) {
  const add = adder("d", 980000);
  const state = toP1Turn("discard-keeps", STARTERS());
  const [p1, p2] = state.players as [PlayerState, PlayerState];
  p1.invadingMonsterZone = [add(state, real("EBP03-015"), "P1")];
  p1.monsterPosition = 1;
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    p1.zones[z] = [];
    p2.zones[z] = [];
  }
  p1.zones[8] = [[add(state, real(BATTRA_LARVA), "P1")]];
  p1.hand = [ORGA, ...hand].map((n) => add(state, real(n), "P1"));
  p1.deck = [add(state, real(FLYING_FORM), "P1"), ...p1.deck];
  p2.monsterPosition = 3;
  const play = getLegalActions(state, "P1").find(
    (a) =>
      a.type === "playBattle" &&
      state.cards[
        p1.hand.find((h) => h.instanceId === a.cardInstanceId)?.cardId ?? -1
      ]?.deckCardNumber === ORGA,
  );
  if (!play) throw new Error("Orga can't be played here");
  const s = advanceToDecision(applyAction(state, play));
  expect(s.pendingChoice?.rule).toBe("5.7.1");
  const legal = getLegalActions(s, "P1");
  return { s, legal };
}

/** The card a discard pick names. */
const named = (s: GameState, a: Action) =>
  a.type === "choose"
    ? s.cards[
        s.players[0]?.hand.find((c) => c.instanceId === a.optionId)?.cardId ??
          -1
      ]?.deckCardNumber
    : undefined;

describe("card rule 37 (#477, a tester's record 25b7bba0 move 8): a discard pick keeps the card this turn's counter needs (5.7.1, 7.4.3)", () => {
  it("Battra (Larva), the only play that makes the counter, isn't discarded while another card can go", () => {
    const { s, legal } = discardPick([
      BATTRA_LARVA,
      FLYING_FORM,
      AGGREGATE_FORM,
    ]);
    // The premise: 4,000 counter power now, their 6,000 threat, and Battra's 2,000 makes it.
    const p1 = s.players[0] as PlayerState;
    expect(counterPowerOf(s, p1)).toBe(4000);
    expect(getThreat(s, "P2")).toBe(6000);
    const dead = cardRulesDead(s, legal, "P1");
    for (const a of legal.filter((x) => x.type === "choose"))
      expect(dead.has(a)).toBe(named(s, a) === BATTRA_LARVA);
    // `discardKeepsCounter: false`: nothing removed for it.
    // #804's `counterWayKeep` off too: rule 7 removes the same pick (it agrees).
    const off = cardRulesDead(s, legal, "P1", undefined, {
      discardKeepsCounter: false,
      counterWayKeep: false,
    });
    for (const a of legal.filter((x) => x.type === "choose"))
      expect(off.has(a)).toBe(false);
  });

  it("with two Battras, discarding one still leaves the counter: nothing removed", () => {
    const { s, legal } = discardPick([BATTRA_LARVA, BATTRA_LARVA, FLYING_FORM]);
    const dead = cardRulesDead(s, legal, "P1");
    for (const a of legal.filter((x) => x.type === "choose"))
      expect(dead.has(a)).toBe(false);
  });

  it("with no card that makes the counter, nothing is removed", () => {
    const { s, legal } = discardPick([FLYING_FORM, AGGREGATE_FORM]);
    const dead = cardRulesDead(s, legal, "P1");
    for (const a of legal.filter((x) => x.type === "choose"))
      expect(dead.has(a)).toBe(false);
  });
});
