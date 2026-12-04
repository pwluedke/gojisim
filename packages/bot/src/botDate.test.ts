import { readFileSync } from "node:fs";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import {
  advanceToDecision,
  type PlayerSetup,
  startGame,
} from "@gojisim/engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import { candidatePool } from "./deckGuess";
import { determinize } from "./determinize";
import { botInput, decklistsOf, seededRng } from "./input";
import { archetypes } from "./recognizer";

function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(`../../cards/data/decks/${file}`, import.meta.url);
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}

/** The machine's clock on `day` (noon UTC); only `Date` is faked. */
const clockOn = (day: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${day}T12:00:00Z`));
};

afterEach(() => {
  vi.useRealTimers();
});

describe("the bots' date (Dec 4: a card release mid-check split a no-play-change replay)", () => {
  it("the premise: the cards a guessed deck draws from change on a release day (ESD05-005, legal from 2026-12-04)", () => {
    const has = (day: string) =>
      candidatePool(undefined, new Date(`${day}T12:00:00Z`)).some(
        (c) => c.deckCardNumber === "ESD05-005",
      );
    expect(has("2026-12-03")).toBe(false);
    expect(has("2026-12-04")).toBe(true);
  });

  it("with the date pinned (`knowledge.asOf`), a determinization is the same whatever day the machine's clock says", () => {
    const decks: [PlayerSetup, PlayerSetup] = [
      { id: "P1", ...official("esd01-starter.txt") },
      { id: "P2", ...official("esd02-starter.txt") },
    ];
    const state = advanceToDecision(startGame({ seed: "bot-date", decks }));
    const me = state.pendingChoice?.player ?? state.turnPlayer;
    const own = state.players.find((p) => p.id === me);
    // The bot's own input, its "today" pinned to Dec 3 (as a check's --date does).
    const input = botInput(
      state,
      me,
      decklistsOf(decks),
      seededRng("bot-date"),
      {},
      "2026-12-03",
    );
    expect(input.knowledge.asOf).toBe("2026-12-03");
    const sample = (day: string) => {
      clockOn(day);
      const s = determinize(input.view, input.knowledge, seededRng("bot-date"));
      vi.useRealTimers();
      const them = s.players.find((p) => p.id !== me);
      return JSON.stringify([
        them?.deck.map((c) => s.cards[c.cardId]?.deckCardNumber),
        them?.hand.map((c) => s.cards[c.cardId]?.deckCardNumber),
        them?.monsterDeck.map((c) => s.cards[c.cardId]?.deckCardNumber),
      ]);
    };
    expect(own).toBeDefined();
    const before = sample("2026-12-03");
    expect(sample("2026-12-04")).toBe(before);
    expect(sample("2026-12-05")).toBe(before);
  });

  it("the recognizer's catalog is resolved per day, not once for the process", () => {
    const a = archetypes(new Date("2026-12-03T12:00:00Z"));
    expect(archetypes(new Date("2026-12-03T23:00:00Z"))).toBe(a);
    clockOn("2026-12-05");
    // The default is the clock's day; a pinned day keeps its own catalog.
    expect(archetypes()).not.toBe(a);
    expect(archetypes(new Date("2026-12-03T12:00:00Z"))).toBe(a);
  });
});
