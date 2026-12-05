import type { Card, CardAbilities } from "@gojisim/cards";
import { afterEach, describe, expect, it } from "vitest";
import {
  advanceToDecision,
  type CardInstance,
  counterPowerOf,
  type GameState,
  type PlayerState,
} from "../src";
import { setTestAbilities } from "../src/testing";
import { inHand, monster, onDeck, place, zoneCardIds } from "./fixtures/real";
import {
  choose,
  opponentOf,
  play,
  playMonster,
  self,
  settle,
  setup,
} from "./fixtures/play";
import { battleCard, monsterCard } from "./fixtures/state";

// Dec 4, 2026: the engine pieces the English starters ESD03–ESD05 need (Paul's approval), each on
// a made-up card with test abilities. Dominate isn't in the Comprehensive Rules yet: its test cites
// the cards' reminder text and Paul's ruling (Dec 4, decision 896).

describe("ESD03–ESD05 engine pieces", () => {
  const numbers: string[] = [];
  afterEach(() => {
    for (const n of numbers.splice(0)) setTestAbilities(n, null);
  });
  function withData(card: Card, abilities: CardAbilities["abilities"]) {
    numbers.push(card.deckCardNumber);
    setTestAbilities(card.deckCardNumber, {
      deckCardNumber: card.deckCardNumber,
      status: "implemented",
      abilities,
    });
    return card;
  }
  const allIds = (player: PlayerState) =>
    Object.values(zoneCardIds(player)).flat();

  it("Dominate (the card's reminder text, ESD03-006; Paul's ruling, Dec 4): active while your monster is in the same zone as, or ahead of, the opponent's monster", () => {
    const counter = (mine: number, theirs: number) => {
      const { state, me, opp } = setup();
      me.monsterPosition = mine as 1;
      opp.monsterPosition = theirs as 1;
      place(
        state,
        me,
        withData(battleCard({ counterOrThreat: 2000 }), [
          {
            kind: "continuous",
            id: "dominate-boost",
            gates: [{ gate: "dominate" }],
            modifiers: [
              {
                stat: "counterPower",
                target: { owner: "you", area: "zones", this: true },
                amount: 3000,
              },
            ],
          },
        ]),
        1,
      );
      return counterPowerOf(state, self(state, me));
    };
    expect(counter(5, 4)).toBe(5000);
    expect(counter(4, 4)).toBe(5000);
    expect(counter(3, 4)).toBe(2000);
  });

  it("zoneOf (ESD05-001 5.7.3, ESD03-004 5.10.1): the number of the zone the card occupies counts the cards milled or revealed", () => {
    const { state, me } = setup(4);
    monster(state, me, monsterCard(2, { traits: ["Godzilla"] }), 4);
    for (let i = 0; i < 6; i++) onDeck(state, me, battleCard());
    const deck = self(state, me).deck.length;
    const mill = withData(monsterCard(2, { traits: ["Godzilla"] }), [
      {
        kind: "triggered",
        id: "enter-mill",
        trigger: { on: "enter" },
        effects: [{ effect: "mill", player: "you", count: { zoneOf: "this" } }],
      },
    ]);
    const after = settle(playMonster(state, me, inHand(state, me, mill)));
    // Its monster is in zone 4: 4 cards.
    expect(deck - self(after, me).deck.length).toBe(4);
  });

  it("revealTop's rest shuffled into the deck (ESD03-004 5.10, 5.3): the cards not taken go back into the deck, hidden again", () => {
    const { state, me } = setup(3);
    monster(state, me, monsterCard(2, { traits: ["Godzilla"] }), 3);
    const taken = onDeck(state, me, monsterCard(4, { id: 968011 }));
    const left = onDeck(state, me, battleCard({ id: 968012 }));
    const deck = self(state, me).deck.length;
    const reveal = withData(monsterCard(2, { traits: ["Godzilla"] }), [
      {
        kind: "triggered",
        id: "enter-reveal",
        trigger: { on: "enter" },
        effects: [
          {
            effect: "revealTop",
            player: "you",
            count: 2,
            take: {
              filter: { owner: "you", area: "deck", type: "Monster" },
              count: { upTo: 1 },
            },
            rest: "shuffleIntoDeck",
          },
        ],
      },
    ]);
    const after = settle(playMonster(state, me, inHand(state, me, reveal)));
    const p = self(after, me);
    expect(p.hand.map((c) => c.cardId)).toContain(taken.cardId);
    // The battle card is back in the deck (one card fewer: the monster card taken), not in the
    // discard pile, and no longer revealed.
    expect(p.deck.length).toBe(deck - 1);
    expect(p.deck.map((c) => c.cardId)).toContain(left.cardId);
    expect(p.discard.map((c) => c.cardId)).not.toContain(left.cardId);
    expect(after.revealed).not.toContain(left.instanceId);
    expect(after.log.some((l) => l.type === "shuffleDeck")).toBe(true);
  });

  it("maxTotalRank as a bound card's rank (ESD05-002 5.12, 10.5.3): any number of cards whose total rank is at most the milled card's", () => {
    const { state, me, opp } = setup(3);
    // The milled card: rank 5.
    onDeck(state, me, battleCard({ rank: 5 }));
    const a = place(state, opp, battleCard({ rank: 2 }), 1);
    const b = place(state, opp, battleCard({ rank: 3 }), 2);
    const c = place(state, opp, battleCard({ rank: 4 }), 3);
    const card = withData(battleCard({ rank: 1 }), [
      {
        kind: "triggered",
        id: "enter-destroy",
        trigger: { on: "enter" },
        effects: [
          { effect: "mill", player: "you", count: 1, as: "milled" },
          {
            effect: "destroy",
            target: {
              select: { owner: "opponent", area: "zones", type: "Battle" },
              count: "anyNumber",
              chooser: "you",
              maxTotalRank: { ref: "milled", field: "rank" },
            },
          },
        ],
      },
    ]);
    let s = advanceToDecision(play(state, me, inHand(state, me, card), 5));
    // All three fit alone (2, 3, 4 ≤ 5); after the rank 2, only the rank 3 still fits (2 + 3).
    expect(s.pendingChoice?.options.map((o) => o.id).sort()).toEqual(
      [a.instanceId, b.instanceId, c.instanceId, "done"].sort(),
    );
    s = advanceToDecision(choose(s, (id) => id === a.instanceId));
    expect(s.pendingChoice?.options.map((o) => o.id).sort()).toEqual(
      [b.instanceId, "done"].sort(),
    );
    s = settle(choose(s, (id) => id === b.instanceId));
    expect(allIds(opponentOf(s, me))).toEqual([c.cardId]);
  });

  it("chooseCards and notBound (ESD03-008 10.5.3, 5.12): you keep 1 battle card, then the opponent keeps 1, and every other battle card is destroyed", () => {
    const { state, me, opp } = setup(3);
    const mine = place(state, me, battleCard({ id: 968001 }), 1);
    place(state, me, battleCard({ id: 968002 }), 2);
    place(state, opp, battleCard({ id: 968003 }), 1);
    const theirs = place(state, opp, battleCard({ id: 968004 }), 2);
    const wipe = withData(battleCard({ id: 968005 }), [
      {
        kind: "triggered",
        id: "keep-one",
        trigger: { on: "enter" },
        effects: [
          {
            effect: "chooseCards",
            target: { owner: "you", area: "zones", type: "Battle" },
            count: { exact: 1 },
            chooser: "you",
            as: "keptByYou",
          },
          {
            effect: "chooseCards",
            target: { owner: "opponent", area: "zones", type: "Battle" },
            count: { exact: 1 },
            chooser: "opponent",
            as: "keptByThem",
          },
          {
            effect: "destroy",
            target: {
              select: {
                owner: "any",
                area: "zones",
                type: "Battle",
                notBound: ["keptByYou", "keptByThem"],
              },
              count: "all",
              chooser: "you",
            },
          },
        ],
      },
    ]);
    let s: GameState = advanceToDecision(
      play(state, me, inHand(state, me, wipe), 5),
    );
    // You declare first (the card's text).
    expect(s.pendingChoice?.player).toBe(me.id);
    s = advanceToDecision(choose(s, (id) => id === mine.instanceId));
    expect(s.pendingChoice?.player).toBe(opp.id);
    s = settle(choose(s, (id) => id === (theirs as CardInstance).instanceId));
    expect(allIds(self(s, me))).toEqual([968001]);
    expect(allIds(opponentOf(s, me))).toEqual([968004]);
  });
});
