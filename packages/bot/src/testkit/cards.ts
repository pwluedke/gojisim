// The bot tests' shared helpers (Paul, Dec 2): each rule's test can live in its own file and
// build positions with these, instead of appending to one big test file. Test-only: not built
// into the package (`tsconfig.json` excludes `src/testkit/`).
import { readFileSync } from "node:fs";
import type { Card } from "@gojisim/cards";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import { getAllCards } from "@gojisim/cards/test-decks";
import {
  advanceToDecision,
  applyAction,
  type CardInstance,
  type GameState,
  type PlayerSetup,
  startGame,
} from "@gojisim/engine";

/** An official deck list's decks (`packages/cards/data/decks/<file>`). */
export function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(`../../../cards/data/decks/${file}`, import.meta.url);
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}

/** A card by number (its own printing, not a parallel). */
export const real = (number: string): Card =>
  getAllCards().find(
    (c) => c.cardNumber === number && c.parentId === null,
  ) as Card;

/** The two starters, P1 ESD01 and P2 ESD02. */
export const STARTERS = (): [PlayerSetup, PlayerSetup] => [
  { id: "P1", ...official("esd01-starter.txt") },
  { id: "P2", ...official("esd02-starter.txt") },
];

/**
 * A card-instance maker: puts `card` into the state's card table and returns a new instance of it
 * owned by `owner`, with ids `<prefix><start>`, `<prefix><start + 1>`, …
 */
export function adder(prefix: string, start: number) {
  let next = start;
  return (state: GameState, card: Card, owner: string): CardInstance => {
    state.cards = { ...state.cards, [card.id]: card };
    return { instanceId: `${prefix}${next++}`, cardId: card.id, owner };
  };
}

/** A new game played on (first options, passes) to P1's first decision of its own turn. */
export function toP1Turn(
  seed: string,
  decks: [PlayerSetup, PlayerSetup],
): GameState {
  let state = advanceToDecision(startGame({ seed, decks }));
  while (state.turnPlayer !== "P1" || state.pendingChoice) {
    const decider = state.pendingChoice?.player ?? state.turnPlayer;
    const choice = state.pendingChoice;
    state = advanceToDecision(
      applyAction(
        state,
        choice
          ? {
              type: "choose",
              player: decider,
              choiceId: choice.id,
              optionId: choice.options[0]!.id,
            }
          : { type: "pass", player: decider },
      ),
    );
  }
  return state;
}
