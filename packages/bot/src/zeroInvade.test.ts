import { readFileSync } from "node:fs";
import { getAllCards } from "@gojisim/cards/all-cards";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import {
  advanceToDecision,
  applyAction,
  type GameState,
  getLegalActions,
  type PlayerSetup,
  startGame,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { botInput, decklistsOf, seededRng } from "./input";
import { ismctsBot, ismctsSettings, search } from "./ismcts";

function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(`../../cards/data/decks/${file}`, import.meta.url);
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}

// P1's main deck is ESD01's with its battle and strategy cards swapped for EBP05-005, an [overlord]
// monster card with no invasion icon (Casual decks may be illegal). Its hand then holds cards that
// can pay for an invasion only to advance 0 zones (1.3.2.2).
const overlord = getAllCards().find((c) => c.cardNumber === "EBP05-005");
if (!overlord) throw new Error("EBP05-005");
const esd01 = official("esd01-starter.txt");
const DECKS: [PlayerSetup, PlayerSetup] = [
  {
    id: "P1",
    monsterDeck: esd01.monsterDeck,
    mainDeck: esd01.mainDeck.map(() => overlord),
  },
  { id: "P2", ...official("esd02-starter.txt") },
];
const LISTS = decklistsOf(DECKS);
const BUDGET = { iterations: 300, maxMs: 1e9 };

function start(): GameState {
  let s = advanceToDecision(startGame({ seed: "zero", decks: DECKS }));
  while (s.turnPlayer !== "P1" || s.pendingChoice || s.step !== "7.3.2") {
    const who = s.pendingChoice?.player ?? s.turnPlayer;
    const a = getLegalActions(s, who).find((x) => x.type !== "concede");
    if (!a) throw new Error("no action");
    s = advanceToDecision(applyAction(s, a));
  }
  return s;
}

describe(
  "zeroInvade (Monarch, Dec 17; CR 1.3.2.2)",
  { timeout: 120_000 },
  () => {
    it("1.3.2.2: an [overlord] card in hand can pay for an invasion that advances 0 zones; the search leaves that move out and never picks it", () => {
      const state = start();
      const legal = getLegalActions(state, "P1");
      expect(legal.some((a) => a.type === "invade")).toBe(true);
      const on = search(
        botInput(state, "P1", LISTS, seededRng("z1"), BUDGET),
        ismctsSettings(BUDGET),
      );
      for (const key of on.rootKeys.filter((k) => k.startsWith("invade:")))
        expect(on.dead.has(key)).toBe(true);
      for (const seed of ["z1", "z2", "z3", "z4", "z5"])
        expect(
          ismctsBot.chooseAction(
            botInput(state, "P1", LISTS, seededRng(seed), BUDGET),
          ).type,
        ).not.toBe("invade");
    });

    it("with the switch off, the 0-zone invasion stays in the search", () => {
      const state = start();
      const off = { ...BUDGET, zeroInvade: 0 };
      const r = search(
        botInput(state, "P1", LISTS, seededRng("z1"), off),
        ismctsSettings(off),
      );
      const invades = r.rootKeys.filter((k) => k.startsWith("invade:"));
      expect(invades.length).toBeGreaterThan(0);
      expect(invades.every((k) => !r.dead.has(k))).toBe(true);
    });
  },
);
