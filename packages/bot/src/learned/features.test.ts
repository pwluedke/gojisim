import { readFileSync } from "node:fs";
import { buildTestDeck } from "@gojisim/cards/test-decks";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type GameRecord,
  getLegalActions,
  startGame,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { actionKey } from "../ismcts";
import { BUCKETS, contextOf, featureStrings } from "./features";

/** A card number (`EBP01-064`, `ESD03-008`), an ability id (`EBP01-064#choose`) or a card id in a key. */
const PRIVATE = [
  /[A-Z]{2,4}\d{2}-\d{3}/,
  /#/,
  /(card|cost|under)\d+/,
  /\d{3,}/,
];
const leaks = (strings: readonly string[]) =>
  strings.filter((s) => PRIVATE.some((p) => p.test(s)));

describe("learned prior features (bot-learning 4B): no card or ability ids (Monarch, Dec 20)", () => {
  it("strips card ids, cost and under cards, and ability ids from crafted keys", () => {
    const deck = (id: "P1" | "P2") => ({
      id,
      ...buildTestDeck("ESD01", `lp-${id}`),
    });
    const state = advanceToDecision(
      startGame({
        version: 1,
        seed: 3,
        decks: [deck("P1"), deck("P2")],
        actions: [],
      } as unknown as GameRecord),
    );
    const someCard = Object.keys(state.cards)[0]!;
    const keys = [
      `playBattle:${someCard}:3:onTop:cost${someCard}`,
      `playMonster:${someCard}:under${someCard}`,
      `invade:${someCard}`,
      `gainRage:${someCard}`,
      `activateStrategy:${someCard}:2`,
      `choose:option:EBP01-064#choose:1`,
      `choose:target:EBP02-037#enter-draw:card${someCard}@P2:8`,
      "pass",
    ];
    for (const key of keys)
      expect(leaks(featureStrings(state, "P1", key))).toEqual([]);
    // With card numbers (Mac-only training), they're there: the test would catch them.
    expect(
      leaks(featureStrings(state, "P1", `invade:${someCard}`, undefined, true))
        .length,
    ).toBeGreaterThan(0);
  });

  it("finds none in any move of a whole test-deck game", () => {
    const deck = (set: string, id: "P1" | "P2") => ({
      id,
      ...buildTestDeck(set, `lp-game-${id}`),
    });
    const record = {
      version: 1,
      seed: 5,
      decks: [deck("ESD01", "P1"), deck("ESD02", "P2")],
      actions: [],
    } as unknown as GameRecord;
    let state = advanceToDecision(startGame(record));
    let checked = 0;
    for (let i = 0; i < 600 && !state.result; i++) {
      const who = state.pendingChoice?.player ?? state.turnPlayer;
      const legal = getLegalActions(state, who).filter(
        (a) => a.type !== "concede",
      );
      const context = contextOf(state, who);
      for (const a of legal) {
        expect(
          leaks(featureStrings(state, who, actionKey(state, a), context)),
        ).toEqual([]);
        checked++;
      }
      const action = (legal.find((a) => a.type !== "pass") ??
        legal[0]) as Action;
      state = advanceToDecision(applyAction(state, action));
    }
    expect(checked).toBeGreaterThan(200);
  });

  it("the shipped weights are bare numbers: no strings, no keys but the bucket count", () => {
    const url = new URL("../../data/learned-priors.json", import.meta.url);
    const data = JSON.parse(readFileSync(url, "utf8")) as Record<
      string,
      unknown
    >;
    expect(Object.keys(data).sort()).toEqual(["buckets", "weights"]);
    expect(data["buckets"]).toBe(BUCKETS);
    const weights = data["weights"] as unknown[];
    expect(weights).toHaveLength(BUCKETS);
    expect(
      weights.every((w) => typeof w === "number" && Number.isFinite(w)),
    ).toBe(true);
  });
});
