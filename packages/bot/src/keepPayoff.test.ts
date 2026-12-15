import type { Card } from "@gojisim/cards";
import { getAllCards } from "@gojisim/cards/test-decks";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type CardInstance,
  type GameState,
  type PlayerSetup,
  type PlayerState,
  startGame,
} from "@gojisim/engine";
import { readFileSync } from "node:fs";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import { describe, expect, it } from "vitest";
import { keepPayoffDead, payoffCards } from "./keepPayoff";
import type { Decklist } from "./types";

const real = (number: string): Card =>
  getAllCards().find(
    (c) => c.cardNumber === number && c.parentId === null,
  ) as Card;
function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(`../../cards/data/decks/${file}`, import.meta.url);
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}
let nextId = 970000;
function add(state: GameState, card: Card, owner: string): CardInstance {
  state.cards = { ...state.cards, [card.id]: card };
  return { instanceId: `k${nextId++}`, cardId: card.id, owner };
}
function base(): { state: GameState; p1: PlayerState } {
  const decks: [PlayerSetup, PlayerSetup] = [
    { id: "P1", ...official("esd01-starter.txt") },
    { id: "P2", ...official("esd02-starter.txt") },
  ];
  let state = advanceToDecision(startGame({ seed: "payoff", decks }));
  while (state.turnPlayer !== "P1" || state.pendingChoice) {
    const d = state.pendingChoice?.player ?? state.turnPlayer;
    const c = state.pendingChoice;
    state = advanceToDecision(
      applyAction(
        state,
        c
          ? {
              type: "choose",
              player: d,
              choiceId: c.id,
              optionId: c.options[0]!.id,
            }
          : { type: "pass", player: d },
      ),
    );
  }
  const p1 = state.players[0] as PlayerState;
  p1.discard.push(...p1.hand);
  p1.hand = [];
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
  return { state, p1 };
}
const rage = (c: CardInstance): Action => ({
  type: "gainRage",
  player: "P1",
  cardInstanceId: c.instanceId,
});
const list = (...numbers: string[]): Decklist => ({
  monsterDeck: [],
  mainDeck: numbers.map(real),
});

describe("card rule 43 (#503b, `keepPayoff`): don't pay costs with your payoff card", () => {
  it("a counter-only strategy (God of Destruction's Counterattack EBP02-072) isn't discarded for rage (8.4.1)", () => {
    const { state, p1 } = base();
    const god = add(state, real("EBP02-072"), "P1");
    const other = add(state, real("ESD01-001"), "P1");
    p1.hand = [god, other];
    expect(payoffCards(state, "P1", undefined).has(god.instanceId)).toBe(true);
    const dead = keepPayoffDead(
      state,
      [rage(god), rage(other)],
      "P1",
      undefined,
    );
    expect(dead).toEqual([rage(god)].map((a) => expect.objectContaining(a)));
    expect(dead).toHaveLength(1);
  });

  it("the last gettable Destoroyah battle card is a payoff while Godzilla vs. Destoroyah EBP01-062's condition is short; with one on the field, or more to come, it isn't", () => {
    const { state, p1 } = base();
    const destoroyah = add(state, real("EBP01-049"), "P1");
    p1.hand = [destoroyah];
    const own = list("EBP01-062", "EBP01-049");
    expect(payoffCards(state, "P1", own).has(destoroyah.instanceId)).toBe(true);
    // Another copy still to come in the deck: not the last one.
    expect(
      payoffCards(state, "P1", list("EBP01-062", "EBP01-049", "EBP01-049")).has(
        destoroyah.instanceId,
      ),
    ).toBe(false);
    // One already on the field meets the condition.
    p1.zones[5] = [[add(state, real("EBP01-049"), "P1")]];
    expect(payoffCards(state, "P1", own).has(destoroyah.instanceId)).toBe(
      false,
    );
  });
});
