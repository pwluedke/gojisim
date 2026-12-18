import { readFileSync } from "node:fs";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import { describe, expect, it } from "vitest";
import {
  advanceToDecision,
  applyAction,
  type GameState,
  getLegalActions,
  startGame,
  stateHash,
} from "../src";
import { activeCards } from "../src/abilities";
import { abilitiesOf, conditionHolds, gatesOpen } from "../src/interpreter";

// Dec 18, 2026 (interpreter speed, Monarch): `activeModifiers` now skips the gates and condition
// of continuous abilities with no modifier the caller wants. That keeps every result identical
// only if evaluating a gate or condition never changes the state. This checks it on every
// continuous ability in play, on states from seeded random games with all five starter decks.

const data = new URL("../../cards/data/", import.meta.url);
const starter = (file: string) => {
  const deck = parseDeckList(
    readFileSync(new URL(`decks/${file}`, data), "utf8"),
  ).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
};
const FILES = [1, 2, 3, 4, 5].map((n) => `esd0${n}-starter.txt`);

/** States from seeded random games, every decision, for each pairing of the starter decks. */
function sampleStates(): GameState[] {
  const found: GameState[] = [];
  for (const [i, a] of FILES.entries())
    for (const b of FILES.slice(i)) {
      let seed = 131 + found.length;
      const rand = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
      let state = advanceToDecision(
        startGame({
          seed: `${a}-${b}`,
          decks: [
            { id: "P1", ...starter(a) },
            { id: "P2", ...starter(b) },
          ],
        }),
      );
      for (let n = 0; n < 200 && state.result === null; n++) {
        found.push(state);
        const who = state.pendingChoice?.player ?? state.turnPlayer;
        const legal = getLegalActions(state, who).filter(
          (x) => x.type !== "concede",
        );
        if (legal.length === 0) break;
        state = advanceToDecision(
          applyAction(state, legal[Math.floor(rand() * legal.length)]!),
        );
      }
    }
  return found;
}

describe("continuous abilities' gates and conditions have no side effects (10.8)", () => {
  it("evaluating every continuous ability's gates and condition leaves the state (and its loop hash) unchanged", () => {
    const states = sampleStates();
    expect(states.length).toBeGreaterThan(500);
    let evaluated = 0;
    for (const state of states) {
      const json = JSON.stringify(state);
      const hash = stateHash(state);
      for (const { card, master } of activeCards(state))
        for (const ability of abilitiesOf(state, card).abilities) {
          if (ability.kind !== "continuous") continue;
          gatesOpen(state, master, ability.gates);
          if (ability.condition)
            conditionHolds(
              {
                state,
                master,
                sourceInstanceId: card.instanceId,
                bindings: {},
              },
              ability.condition,
            );
          evaluated++;
          expect(stateHash(state)).toBe(hash);
        }
      expect(JSON.stringify(state)).toBe(json);
    }
    expect(evaluated).toBeGreaterThan(1000);
  });
});
