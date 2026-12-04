import type { Card } from "@gojisim/cards";
import { describe, expect, it } from "vitest";
import {
  applyAction,
  counterPowerOf,
  type GameState,
  getThreat,
  type PlayerState,
} from "../src";
import {
  inDiscard,
  inHand,
  monster,
  onDeck,
  place,
  real,
  zoneCardIds,
} from "./fixtures/real";
import {
  godzilla,
  invade,
  invader,
  opponentOf,
  opponentsTurn,
  playMonster,
  self,
  settle,
  settleUntil,
  setup,
} from "./fixtures/play";
import {
  addCard,
  battleCard,
  monsterCard,
  strategyCard,
} from "./fixtures/state";

// Dec 4, 2026: the English starters ESD03 (Godzilla・Red), ESD04 (Destoroyah・Blue) and ESD05 (King
// Ghidorah・Green), the cards whose abilities run on the existing effects. One test (or more) per
// card, named with its rules. The rest (Dominate and the others) come with the engine PR.

const pass = (state: GameState) =>
  applyAction(state, { type: "pass", player: state.turnPlayer });

const inStrategy = (state: GameState, player: PlayerState, card: Card) =>
  player.strategyZones[0].push({
    card: addCard(state, card, player.id),
    placedOnTurn: state.turn,
  });

/** Cards under the player's monster, bottom first (3.2). */
function under(state: GameState, player: PlayerState, cards: Card[]) {
  player.invadingMonsterZone.unshift(
    ...cards.map((c) => addCard(state, c, player.id)),
  );
}

const allZoneIds = (player: PlayerState) =>
  Object.values(zoneCardIds(player)).flat();

describe("ESD03 Godzilla・Red", () => {
  it("ESD03-001 8.6.1.1, 5.13.3: invading, a monster card discarded for the invade action raises its rage by 1 for each zone advanced", () => {
    const run = (paid: Card) => {
      const { state, me } = setup(1);
      monster(state, me, real("ESD03-001"), 1);
      const before = self(state, me).rage;
      const after = settle(invade(state, me, inHand(state, me, paid)));
      return self(after, me).rage - before;
    };
    expect(run(monsterCard(2, { invadeZones: 1 }))).toBe(1);
    // An invade-2 monster card: 2 zones, so 2 rage.
    expect(run(monsterCard(2, { invadeZones: 2 }))).toBe(2);
    // A battle card paid: nothing.
    expect(run(battleCard({ invadeZones: 1 }))).toBe(0);
  });

  it("ESD03-002 5.12: on enter, every rank 3 or lower battle card of both players is destroyed", () => {
    const { state, me, opp } = setup(3);
    // A rank II red Godzilla to stack it on (8.5.1: the same rank, a shared trait).
    monster(state, me, godzilla(2), 3);
    place(state, me, battleCard({ id: 967001, rank: 3 }), 1);
    place(state, me, battleCard({ id: 967002, rank: 4 }), 2);
    place(state, opp, battleCard({ id: 967003, rank: 2 }), 1);
    place(state, opp, battleCard({ id: 967004, rank: 7 }), 2);
    const after = settle(
      playMonster(state, me, inHand(state, me, real("ESD03-002"))),
    );
    expect(allZoneIds(self(after, me))).toEqual([967002]);
    expect(allZoneIds(opponentOf(after, me))).toEqual([967004]);
  });
});

describe("ESD04 Destoroyah・Blue", () => {
  it("ESD04-002 5.17: invading, one of your rank 6 or lower battle cards with [evolution] evolves", () => {
    const { state, me } = setup(1);
    monster(state, me, real("ESD04-002"), 1);
    // Destoroyah Aggregate Form EBP01-049 ([evolution-6][destoroyah]) in zone 2, and Destoroyah
    // Flying Form EBP01-054 (rank 6, a Destoroyah battle card) in the deck.
    // Zone 5: off the zones the invasion enters (a card there would be crushed, 11.3).
    place(state, me, real("EBP01-049"), 5);
    onDeck(state, me, real("EBP01-054"));
    const after = settle(invade(state, me, invader(state, me)));
    const stack = self(after, me).zones[5][0];
    expect(stack?.map((c) => after.cards[c.cardId]?.deckCardNumber)).toEqual([
      "EBP01-049",
      "EBP01-054",
    ]);
  });

  it("ESD04-003 5.10: on enter, a card named Godzilla vs. Destoroyah returns from your discard pile to your hand", () => {
    const { state, me } = setup(3);
    monster(
      state,
      me,
      monsterCard(3, { traits: ["Destoroyah"], colors: ["Blue"] }),
      3,
    );
    inDiscard(state, me, real("EBP01-062"));
    const after = settle(
      playMonster(state, me, inHand(state, me, real("ESD04-003"))),
    );
    // A card that changes areas is a new instance (3.1.3): check the card itself.
    expect(
      self(after, me).hand.map((c) => after.cards[c.cardId]?.deckCardNumber),
    ).toContain("EBP01-062");
    expect(
      self(after, me).discard.map((c) => after.cards[c.cardId]?.deckCardNumber),
    ).not.toContain("EBP01-062");
  });

  it("ESD04-003 5.9: invading, a Destoroyah battle card from your discard pile goes to the bottom of your deck", () => {
    const { state, me } = setup(1);
    monster(state, me, real("ESD04-003"), 1);
    inDiscard(state, me, real("EBP01-054"));
    inDiscard(state, me, battleCard());
    const after = settle(invade(state, me, invader(state, me)));
    const bottom = self(after, me).deck.at(-1);
    expect(bottom && after.cards[bottom.cardId]?.deckCardNumber).toBe(
      "EBP01-054",
    );
  });

  it("ESD04-005 7.4.1, 5.12: at the beginning of the opponent's counter phase, with no card in your strategy zones, every battle card in your zones is destroyed, this one too", () => {
    const run = (withStrategy: boolean) => {
      const { state, me } = opponentsTurn();
      // Zones 2 and 3: off your own monster's zone (a card there would be crushed, 11.3).
      place(state, me, real("ESD04-005"), 2);
      place(state, me, battleCard({ id: 967011 }), 3);
      if (withStrategy) inStrategy(state, me, strategyCard());
      const after = settleUntil(pass(state), "7.4.2");
      return allZoneIds(self(after, me)).length;
    };
    expect(run(false)).toBe(0);
    expect(run(true)).toBe(2);
  });

  it("ESD04-006 6.1.2: on the opponent's turn, your monster gains +5000 threat for each Destoroyah battle card in your zones, an evolved stack counting once", () => {
    const { state, me } = opponentsTurn();
    monster(state, me, monsterCard(1, { counterOrThreat: 5000 }), 3);
    place(state, me, real("EBP01-049"), 1);
    place(state, me, real("EBP01-054"), 2);
    // A stack (Aggregate Form under Flying Form): one card on top.
    place(state, me, real("EBP01-049"), 4);
    self(state, me).zones[4][0]?.push(addCard(state, real("EBP01-054"), me.id));
    const without = getThreat(state, me.id);
    inStrategy(state, me, real("ESD04-006"));
    expect(getThreat(state, me.id) - without).toBe(3 * 5000);
  });
});

describe("ESD05 King Ghidorah・Green", () => {
  it("ESD05-004 6.1.2: with a card under your monster card, it gains +3000 counter power", () => {
    const { state, me } = setup(3);
    monster(state, me, monsterCard(2), 3);
    place(state, me, real("ESD05-004"), 1);
    const bare = counterPowerOf(state, self(state, me));
    under(state, me, [monsterCard(1)]);
    expect(counterPowerOf(state, self(state, me)) - bare).toBe(3000);
  });
});
