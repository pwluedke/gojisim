import { readFileSync } from "node:fs";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import { getAllCards } from "@gojisim/cards/test-decks";
import {
  advanceToDecision,
  type CardInstance,
  type GameState,
  type PlayerSetup,
  startGame,
} from "@gojisim/engine";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoardView } from "./BoardView";
import { boardModel } from "./model";
import { Preview } from "./Preview";

/*
 * Dec 18 (Paul: "make sure every card works"): every Set 5 (EBP05) deck card renders on the
 * board and in its preview, from either seat, where it sits in a game: a battle card in a zone, a
 * strategy card in a strategy zone, a monster card as the invading monster.
 */
function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(
    `../../../../packages/cards/data/decks/${file}`,
    import.meta.url,
  );
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}

const set5 = getAllCards().filter(
  (c) => c.set === "EBP05" && c.parentId === null,
);

function withCard(number: string): { state: GameState; id: string } {
  const state = advanceToDecision(
    startGame({
      seed: `set5-${number}`,
      decks: [
        { id: "P1", ...official("esd01-starter.txt") },
        { id: "P2", ...official("esd02-starter.txt") },
      ],
    }),
  );
  const card = set5.find((c) => c.deckCardNumber === number)!;
  state.cards = { ...state.cards, [card.id]: card };
  const p1 = state.players[0];
  const instance: CardInstance = {
    instanceId: "c995001",
    cardId: card.id,
    owner: "P1",
  };
  if (card.type === "Battle") p1.zones[2] = [[instance]];
  else if (card.type === "Strategy")
    p1.strategyZones[0] = [{ card: instance, placedOnTurn: state.turn }];
  else p1.invadingMonsterZone = [...p1.invadingMonsterZone, instance];
  return { state, id: instance.instanceId };
}

describe("Set 5 cards render on the board (Dec 18 audit)", () => {
  it("all 67 Set 5 deck cards are here", () => {
    expect(new Set(set5.map((c) => c.deckCardNumber)).size).toBe(67);
  });

  for (const number of [...new Set(set5.map((c) => c.deckCardNumber))].sort())
    it(`${number}: the board and its preview render it from both seats, with its name`, () => {
      const { state, id } = withCard(number);
      const name =
        state.cards[
          state.players[0].zones[2][0]?.[0]?.cardId ??
            state.players[0].strategyZones[0][0]?.card.cardId ??
            state.players[0].invadingMonsterZone.at(-1)!.cardId
        ]!.name;
      for (const seat of ["P1", "P2"] as const) {
        const model = boardModel(state, seat);
        expect(() =>
          renderToStaticMarkup(<BoardView model={model} prompt={null} />),
        ).not.toThrow();
        const preview = renderToStaticMarkup(
          <Preview model={model} instanceId={id} />,
        );
        // React escapes &, ", ' and < in text.
        expect(preview).toContain(
          name
            .replace(/&/g, "&amp;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#x27;")
            .replace(/</g, "&lt;"),
        );
      }
    });
});
