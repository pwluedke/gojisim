import { readFileSync } from "node:fs";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type GameState,
  getLegalActions,
  type PlayerSetup,
  startGame,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { botInput, decklistsOf, seededRng } from "./input";
import { actionKey, ismctsSettings, search } from "./ismcts";
import { strategyZoneDuplicateKeys } from "./prune";

/*
 * `mergeStrategyZones` (Set 5 play check, Dec 18): a strategy card's activations into different
 * empty strategy zones (8.3, 4.5) are one move at the root; only the lowest-numbered zone stays.
 */
function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(`../../cards/data/decks/${file}`, import.meta.url);
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}
const DECKS: [PlayerSetup, PlayerSetup] = [
  { id: "P1", ...official("esd01-starter.txt") },
  { id: "P2", ...official("esd02-starter.txt") },
];
const LISTS = decklistsOf(DECKS);
const BUDGET = { iterations: 200, maxMs: 1e9 };

/** The first main-phase decision of P1 with a strategy card it can activate into either zone. */
function start(): GameState {
  let s = advanceToDecision(startGame({ seed: "msz", decks: DECKS }));
  for (let i = 0; i < 400; i++) {
    const who = s.pendingChoice?.player ?? s.turnPlayer;
    const legal = getLegalActions(s, who);
    if (
      who === "P1" &&
      !s.pendingChoice &&
      new Set(
        legal.flatMap((a) =>
          a.type === "activateStrategy" ? [a.strategyZone] : [],
        ),
      ).size > 1
    )
      return s;
    const a =
      legal.find((x) => x.type === "pass") ??
      legal.find((x) => x.type !== "concede");
    if (!a) throw new Error("no action");
    s = advanceToDecision(applyAction(s, a));
  }
  throw new Error("no spot with two empty strategy zones");
}

describe(
  "mergeStrategyZones (Set 5 play check, Dec 18)",
  { timeout: 120_000 },
  () => {
    it("8.3, 4.5: keeps one activation per strategy card, into the lowest-numbered empty zone", () => {
      const acts: Action[] = [
        {
          type: "activateStrategy",
          player: "P1",
          cardInstanceId: "c1",
          strategyZone: 2,
        },
        {
          type: "activateStrategy",
          player: "P1",
          cardInstanceId: "c1",
          strategyZone: 1,
        },
        {
          type: "activateStrategy",
          player: "P1",
          cardInstanceId: "c2",
          strategyZone: 2,
        },
        { type: "pass", player: "P1" },
      ];
      const key = (a: Action) =>
        a.type === "activateStrategy"
          ? `${a.cardInstanceId}:${a.strategyZone}`
          : a.type;
      // c1's zone 2 goes; c2 has only zone 2, so it stays.
      expect([...strategyZoneDuplicateKeys(acts, key)]).toEqual(["c1:2"]);
    });

    it("8.3: in a real game, the search leaves out every activation but each card's lowest zone; off, it keeps them all", () => {
      const state = start();
      const legal = getLegalActions(state, "P1");
      const zoneKeys = legal
        .filter((a) => a.type === "activateStrategy")
        .map((a) => actionKey(state, a));
      const on = search(
        botInput(state, "P1", LISTS, seededRng("m1"), BUDGET),
        ismctsSettings(BUDGET),
      );
      const merged = zoneKeys.filter((k) => on.dead.has(k));
      expect(merged.length).toBeGreaterThan(0);
      // One activation per card stays.
      const cards = new Set(
        legal.flatMap((a) =>
          a.type === "activateStrategy" ? [a.cardInstanceId] : [],
        ),
      );
      expect(zoneKeys.length - merged.length).toBe(cards.size);
      const offSettings = { ...BUDGET, mergeStrategyZones: 0 };
      const off = search(
        botInput(state, "P1", LISTS, seededRng("m1"), offSettings),
        ismctsSettings(offSettings),
      );
      expect(zoneKeys.some((k) => off.dead.has(k))).toBe(false);
    });
  },
);
