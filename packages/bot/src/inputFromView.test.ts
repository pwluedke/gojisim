import { readFileSync } from "node:fs";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import {
  advanceToDecision,
  applyAction,
  type GameState,
  getLegalActions,
  getPlayerView,
  type PlayerId,
  type PlayerSetup,
  startGame,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { easyBot } from "./difficulty";
import { botInput, botInputFromView, decklistsOf, seededRng } from "./input";

function official(file: string, id: PlayerId): PlayerSetup {
  const url = new URL(`../../cards/data/decks/${file}`, import.meta.url);
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { id, monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}

const decks: [PlayerSetup, PlayerSetup] = [
  official("esd01-starter.txt", "P1"),
  official("esd02-starter.txt", "P2"),
];

/** Positions along a game the Easy bot plays for both seats, one per decision. */
function positions(count: number): GameState[] {
  let state = advanceToDecision(startGame({ seed: "advisor-h2h", decks }));
  const out: GameState[] = [];
  for (let i = 0; i < count && !state.result; i++) {
    out.push(state);
    const me = (state.pendingChoice?.player ?? state.turnPlayer) as PlayerId;
    const action = easyBot.chooseAction(
      botInput(state, me, decklistsOf(decks), seededRng(`p${i}`), {
        iterations: 8,
      }),
    );
    state = advanceToDecision(applyAction(state, action));
  }
  return out;
}

describe("#478 phase 4: the Advisor's input from a head to head seat's view", () => {
  const states = positions(40);

  it("botInputFromView (the seat's view, its legal moves, its own deck) is botInput's input at every decision: nothing hidden is used", () => {
    expect(states.length).toBeGreaterThan(20);
    for (const state of states) {
      const me = (state.pendingChoice?.player ?? state.turnPlayer) as PlayerId;
      const own = decklistsOf(decks)[me];
      const full = botInput(state, me, decklistsOf(decks), () => 0);
      const fromView = botInputFromView(
        getPlayerView(state, me),
        getLegalActions(state, me),
        own,
        () => 0,
      );
      expect(fromView.view).toEqual(full.view);
      expect(fromView.legalActions).toEqual(full.legalActions);
      expect(fromView.knowledge).toEqual(full.knowledge);
      // Only the player's own deck is known: never the other player's.
      expect(Object.keys(fromView.knowledge.decks)).toEqual([me]);
    }
  });

  it("the seat's view never holds the other hand's cards or either deck's order", () => {
    for (const state of states) {
      const me = (state.pendingChoice?.player ?? state.turnPlayer) as PlayerId;
      const view = getPlayerView(state, me);
      const other = view.players.find((p) => p.id !== me);
      const revealed = new Set(state.revealed);
      const theirs = state.players.find((p) => p.id !== me);
      for (const card of theirs?.hand ?? [])
        if (!revealed.has(card.instanceId))
          expect(JSON.stringify(other?.hand)).not.toContain(
            `"${card.instanceId}"`,
          );
      for (const card of theirs?.deck ?? [])
        expect(JSON.stringify(view)).not.toContain(`"${card.instanceId}"`);
    }
  });

  it("the same seed gives the same advice from either input", () => {
    for (const state of states.slice(0, 6)) {
      const me = (state.pendingChoice?.player ?? state.turnPlayer) as PlayerId;
      const settings = { iterations: 16 };
      const a = easyBot.chooseAction(
        botInput(state, me, decklistsOf(decks), seededRng("same"), settings),
      );
      const b = easyBot.chooseAction(
        botInputFromView(
          getPlayerView(state, me),
          getLegalActions(state, me),
          decklistsOf(decks)[me],
          seededRng("same"),
          settings,
        ),
      );
      expect(b).toEqual(a);
    }
  });
});
