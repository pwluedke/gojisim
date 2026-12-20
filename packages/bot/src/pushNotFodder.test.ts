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
import { pushNotFodderDead } from "./pushNotFodder";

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
  let state = advanceToDecision(startGame({ seed: "push-not-fodder", decks }));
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

const invade = (c: CardInstance): Action => ({
  type: "invade",
  player: "P1",
  cardInstanceId: c.instanceId,
});

describe("card rule 48 (R-91, #733, `pushNotFodder`): a push strategy isn't invasion fodder", () => {
  it("Godzilla Landing EBP01-030 isn't paid for an invasion while another card can pay (8.6.1)", () => {
    const { state, p1 } = base();
    const landing = add(state, real("EBP01-030"), "P1");
    const spare = add(state, real("EBP01-004"), "P1");
    p1.hand = [landing, spare];
    const actions = [invade(landing), invade(spare)];
    expect(pushNotFodderDead(state, actions, "P1")).toEqual([actions[0]]);
  });

  it("a vertical-move push strategy (The Slithering Disaster EBP04-078) is kept out too", () => {
    const { state, p1 } = base();
    const disaster = add(state, real("EBP04-078"), "P1");
    const spare = add(state, real("EBP01-004"), "P1");
    p1.hand = [disaster, spare];
    const actions = [invade(disaster), invade(spare)];
    expect(pushNotFodderDead(state, actions, "P1")).toEqual([actions[0]]);
  });

  it("the invasion stays when only push strategies can pay for it", () => {
    const { state, p1 } = base();
    const a = add(state, real("EBP01-030"), "P1");
    const b = add(state, real("EBP01-030"), "P1");
    p1.hand = [a, b];
    expect(pushNotFodderDead(state, [invade(a), invade(b)], "P1")).toEqual([]);
  });

  it("leaves other cards' invasions alone, and does nothing on the opponent's turn", () => {
    const { state, p1 } = base();
    const spare = add(state, real("EBP01-004"), "P1");
    const other = add(state, real("ESD01-001"), "P1");
    p1.hand = [spare, other];
    expect(
      pushNotFodderDead(state, [invade(spare), invade(other)], "P1"),
    ).toEqual([]);
    const landing = add(state, real("EBP01-030"), "P1");
    p1.hand.push(landing);
    expect(
      pushNotFodderDead(
        { ...state, turnPlayer: "P2" },
        [invade(landing), invade(spare)],
        "P1",
      ),
    ).toEqual([]);
  });
});
