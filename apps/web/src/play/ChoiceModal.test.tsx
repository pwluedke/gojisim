import { readFileSync } from "node:fs";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import {
  advanceToDecision,
  boardModel,
  type GameState,
  type PlayerSetup,
  startGame,
} from "@gojisim/engine";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { choiceHeading, choiceSource } from "../game/labels";
import { stateFromView } from "../online/shadow";
import { ChoiceModal } from "./ChoiceModal";

function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(
    `../../../../packages/cards/data/decks/${file}`,
    import.meta.url,
  );
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}

function game(): GameState {
  return advanceToDecision(
    startGame({
      seed: "m5c",
      decks: [
        { id: "P1", ...official("esd01-starter.txt") },
        { id: "P2", ...official("esd02-starter.txt") },
      ],
    }),
  );
}

const names = (id: string) => (id === "P1" ? "You" : "Bot");

describe("choice modal (M5c)", () => {
  // Paul, Dec 20: online, a card still in the searched deck had no picture (12.6.2, 5.8).
  it("an online deck search shows every offered card's picture", () => {
    const state = game();
    const [p1] = state.players;
    // Cards named nowhere else in P1's view: only in the deck.
    const known = boardModel(state, "P1").view.cards;
    const card = p1.deck.find((c) => !known[c.cardId]);
    if (!card) throw new Error("no deck-only card");
    state.pendingChoice = {
      id: 99,
      player: "P1",
      kind: "target",
      rule: "12.6.2",
      options: [{ id: card.instanceId, cardId: card.cardId, abilityId: null }],
      private: true,
    };
    const online = stateFromView(boardModel(state, "P1").view);
    const html = renderToStaticMarkup(
      <ChoiceModal
        state={online}
        heading=""
        source={null}
        actions={[
          {
            type: "choose",
            player: "P1",
            choiceId: 99,
            optionId: card.instanceId,
          },
        ]}
        manualCards={[]}
        onAction={() => {}}
        labelOf={(action) => action.type}
      />,
    );
    expect(html).toContain(`src="/cards/${card.cardId}-thumb.webp"`);
  });

  // No card in the data has two destroy replacements, so no real game reaches a
  // `replacementOrder` choice (10.9.2.1); this fixture state injects one.
  it("replacementOrder: heading, and each replacement as a large card option", () => {
    const state = game();
    const [a, b] = Object.values(state.cards);
    if (!a || !b) throw new Error("no cards");
    state.turnPlayer = "P2";
    state.pendingChoice = {
      id: 99,
      player: "P1",
      kind: "replacementOrder",
      rule: "10.9.2.1",
      options: [
        { id: `${a.deckCardNumber}#instead`, cardId: a.id, abilityId: null },
        { id: `${b.deckCardNumber}#instead`, cardId: b.id, abilityId: null },
      ],
    };
    const html = renderToStaticMarkup(
      <ChoiceModal
        state={state}
        heading={choiceHeading(state, names)}
        source={choiceSource(state)}
        actions={state.pendingChoice.options.map((o) => ({
          type: "choose" as const,
          player: "P1",
          choiceId: 99,
          optionId: o.id,
        }))}
        manualCards={[]}
        onAction={() => {}}
        labelOf={(action) => action.type}
      />,
    );
    expect(html).toContain('data-kind="replacementOrder"');
    expect(html).toContain(
      "You are choosing which replacement applies during Bot&#x27;s turn",
    );
    expect(html.match(/data-testid="choice-option"/g)).toHaveLength(2);
    expect(html).toContain(`/cards/${a.id}-thumb.webp`);
    expect(html).toContain(`/cards/${b.id}-thumb.webp`);
    expect(html).not.toContain('data-testid="choice-done"');
  });

  it("headings name the seats: You, Bot, or P1 / P2 in hotseat", () => {
    const state = game();
    state.turnPlayer = "P2";
    state.pendingChoice = {
      id: 1,
      player: "P1",
      kind: "nextMonster",
      rule: "5.15.1.2",
      options: [],
    };
    expect(choiceHeading(state, names)).toBe(
      "You are choosing your next monster during Bot's turn",
    );
    expect(choiceHeading(state, (id) => id)).toBe(
      "P1 is choosing their next monster during P2's turn",
    );
    state.turnPlayer = "P1";
    expect(choiceHeading(state, names)).toBe(
      "You are choosing your next monster",
    );
    expect(choiceSource(state)).toBe("The counter (5.15.1.2)");
  });
});

describe("copies of one card in a pick (#421)", () => {
  it("each copy shows its zone on the card itself; a card with no copy among the options doesn't", () => {
    const state = game();
    const [gam, other] = Object.values(state.cards);
    if (!gam || !other) throw new Error("no cards");
    const p2 = state.players.find((p) => p.id === "P2")!;
    const copy = (n: number, cardId: number) => ({
      instanceId: `c99${n}`,
      cardId,
      owner: "P2",
    });
    p2.zones[2] = [[copy(1, gam.id)]];
    p2.zones[8] = [[copy(2, gam.id)]];
    p2.zones[5] = [[copy(3, other.id)]];
    state.pendingChoice = {
      id: 98,
      player: "P1",
      kind: "target",
      rule: "10.5.3",
      options: [
        { id: "c991", cardId: gam.id, abilityId: null },
        { id: "c992", cardId: gam.id, abilityId: null },
        { id: "c993", cardId: other.id, abilityId: null },
      ],
    };
    const html = renderToStaticMarkup(
      <ChoiceModal
        state={state}
        heading={choiceHeading(state, names)}
        source={choiceSource(state)}
        actions={state.pendingChoice.options.map((o) => ({
          type: "choose" as const,
          player: "P1",
          choiceId: 98,
          optionId: o.id,
        }))}
        manualCards={[]}
        onAction={() => {}}
        labelOf={(action) => action.type}
      />,
    );
    const badges = [
      ...html.matchAll(/data-testid="choice-zone"[^>]*>([^<]*)</g),
    ].map((m) => m[1]);
    expect(badges).toEqual(["Zone 2 (opponent)", "Zone 8 (opponent)"]);
  });
});
