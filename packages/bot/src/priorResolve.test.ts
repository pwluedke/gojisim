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
import { settleOwnChoices } from "./ismcts";

/*
 * `priorResolve` (Set 5 play check, Dec 18): a new move's prior is scored after the mover's own
 * choices inside its effect (10.5: the effect's choices are made as it resolves), not halfway.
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

/** A main-phase play in a starter game that stops at its own player's choice in its effect. */
function spot(fits: (after: GameState) => boolean = () => true): {
  state: GameState;
  action: Action;
  after: GameState;
} {
  for (const seed of ["pr1", "pr2", "pr3", "pr4"]) {
    let s = advanceToDecision(startGame({ seed, decks: DECKS }));
    for (let i = 0; i < 300 && s.result === null; i++) {
      const who = s.pendingChoice?.player ?? s.turnPlayer;
      const legal = getLegalActions(s, who).filter((a) => a.type !== "concede");
      if (!s.pendingChoice)
        for (const a of legal) {
          if (a.type !== "activateStrategy" && a.type !== "playBattle")
            continue;
          const after = advanceToDecision(applyAction(s, a));
          if (
            after.pendingChoice?.player === who &&
            after.resolution &&
            fits(after)
          )
            return { state: s, action: a, after };
        }
      const pass = legal.find((a) => a.type === "pass");
      s = advanceToDecision(applyAction(s, pass ?? legal[0]!));
    }
  }
  throw new Error("no spot found");
}

describe(
  "priorResolve (Set 5 play check, Dec 18)",
  { timeout: 120_000 },
  () => {
    it("10.5: a play that stops at its player's own choice is settled before its prior is scored; the original state is untouched", () => {
      const { after, action } = spot();
      const mover = action.player;
      const json = JSON.stringify(after);
      const settled = settleOwnChoices(after, mover);
      expect(settled).not.toBe(after);
      // Settled: no longer at that player's own choice in the same resolution, or 3 choices later.
      expect(
        settled.pendingChoice?.id !== after.pendingChoice?.id ||
          settled.pendingChoice?.player !== mover,
      ).toBe(true);
      expect(JSON.stringify(after)).toBe(json);
    });

    it("a state that isn't at the mover's own choice comes back as it is", () => {
      const { state } = spot();
      expect(settleOwnChoices(state, state.turnPlayer)).toBe(state);
    });

    it("priorResolveBest (Dec 18): a choice of up to 6 options takes the option the value function rates best", () => {
      const { after, action } = spot();
      const mover = action.player;
      const choice = after.pendingChoice!;
      const cap = choice.options.length;
      const reached = choice.options.flatMap((o) => {
        try {
          return [
            advanceToDecision(
              applyAction(after, {
                type: "choose",
                player: mover,
                choiceId: choice.id,
                optionId: o.id,
              }),
            ),
          ];
        } catch {
          return [];
        }
      });
      expect(reached.length).toBeGreaterThan(1);
      // Rate only the last option's path well; the quick pick would take an earlier one.
      const target = reached[reached.length - 1]!;
      const onPath = (s: GameState) =>
        JSON.stringify(s.log.slice(0, target.log.length)) ===
        JSON.stringify(target.log);
      const rate = (s: GameState) => (onPath(s) ? 1 : 0);
      // Within the cap the best-rated option is taken; the quick pick takes another one.
      expect(onPath(settleOwnChoices(after, mover, rate, cap))).toBe(true);
      expect(onPath(settleOwnChoices(after, mover))).toBe(false);
      // Above the cap (6 by default; this choice has more) the quick pick stays.
      if (cap > 6)
        expect(onPath(settleOwnChoices(after, mover, rate))).toBe(false);
    });
  },
);
