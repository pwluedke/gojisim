import {
  type Action,
  advanceToDecision,
  applyAction,
  getLegalActions,
  type GameState,
  type PlayerId,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { decide, decklistsOf } from "./index";
import { botInput, seededRng } from "./input";
import { difficultySettings, PRESETS } from "./difficulty";
import { strategyNeeded } from "./strategyNeeded";
import { add, DECKS, real, withGodzilla1995 } from "./testkit/cardRules";

/** P1's main phase with Godzilla (1995) EBP03-013 just played and `cards` in hand, no strategy card in play. */
function uncovered(cards: string[]) {
  const { state, p1, play } = withGodzilla1995();
  p1.hand.push(...cards.map((c) => add(state, real(c), "P1")));
  let next = advanceToDecision(applyAction(state, play() as Action));
  for (let i = 0; next.pendingChoice?.player === "P1" && i < 5; i++)
    next = advanceToDecision(
      applyAction(next, getLegalActions(next, "P1")[0] as Action),
    );
  return next;
}

/** The starters' lists with the cards the position adds. */
const LISTS = decklistsOf([
  {
    ...DECKS[0],
    monsterDeck: [...DECKS[0].monsterDeck],
    mainDeck: [
      ...DECKS[0].mainDeck,
      real("EBP03-013"),
      real("ESD01-004"),
      real("EBP01-062"),
      real("EBP01-062"),
      real("EBP01-062"),
    ],
  },
  DECKS[1],
]);

/** Godzilla vs. Destoroyah: a strategy card that only adds counter power (play rule 4 and card rule 5 hold it). */
const COUNTER_ONLY = "EBP01-062";

const step = (state: GameState, player: PlayerId, type: Action["type"]) => {
  const action = getLegalActions(state, player).find((a) => a.type === type);
  if (!action) throw new Error(`no ${type}`);
  return advanceToDecision(applyAction(state, action));
};

describe("card rule 49 (#753, `strategyNeeded`): a strategy card goes down before the turn ends when the monster loses the game without one", () => {
  it("CR v1.2 7.4.1, 1.2.4: ending both turns with no strategy card in play loses the game to Godzilla (1995); with one played first, it doesn't", () => {
    const toCounterPhase = (state: GameState) => {
      let s = step(state, "P1", "pass");
      for (let i = 0; i < 20 && !s.result && s.turnPlayer === "P2"; i++) {
        const who = (s.pendingChoice?.player ?? s.turnPlayer) as PlayerId;
        s = step(s, who, s.pendingChoice ? "choose" : "pass");
      }
      return s;
    };
    const lost = toCounterPhase(uncovered([COUNTER_ONLY]));
    expect(lost.result).toMatchObject({ winner: "P2", reason: "effect" });
    const kept = toCounterPhase(
      step(uncovered([COUNTER_ONLY]), "P1", "activateStrategy"),
    );
    expect(kept.result?.reason).not.toBe("effect");
  });

  it("frees the strategy cards and rules out the pass; nothing once one is in play, without one to play, or with another monster", () => {
    const state = uncovered([COUNTER_ONLY]);
    const legal = getLegalActions(state, "P1");
    const needed = strategyNeeded(state, legal, "P1");
    expect(needed?.passes.map((a) => a.type)).toEqual(["pass"]);
    expect(needed?.plays).toEqual(
      legal.filter((a) => a.type === "activateStrategy"),
    );
    // One isn't enough: the opponent can destroy it (Godzilla Ultima EBP04-025), so it asks for two.
    const two = uncovered([COUNTER_ONLY, COUNTER_ONLY]);
    const one = step(two, "P1", "activateStrategy");
    expect(
      strategyNeeded(one, getLegalActions(one, "P1"), "P1")?.passes,
    ).toHaveLength(1);
    // With no second card to play, the turn may end.
    const only = step(state, "P1", "activateStrategy");
    expect(strategyNeeded(only, getLegalActions(only, "P1"), "P1")).toBeNull();
    const covered = step(one, "P1", "activateStrategy");
    expect(
      strategyNeeded(covered, getLegalActions(covered, "P1"), "P1"),
    ).toBeNull();
    const { state: before, p1 } = withGodzilla1995();
    p1.hand.push(add(before, real(COUNTER_ONLY), "P1"));
    expect(
      strategyNeeded(before, getLegalActions(before, "P1"), "P1"),
    ).toBeNull();
    const none = uncovered(["ESD01-012"]);
    expect(strategyNeeded(none, getLegalActions(none, "P1"), "P1")).toBeNull();
  });

  const pick = (
    state: GameState,
    level: number,
    seed: number,
    strategyNeeded: number,
  ) =>
    decide(
      botInput(state, "P1", LISTS, seededRng(`r49-${seed}`), {
        ...difficultySettings(level),
        iterations: 40,
        maxMs: 1e9,
        strategyNeeded,
        // Every other pick a blunder at Medium, to check blunders too.
        ...(level === PRESETS.medium && seed % 2 ? { blunder: 1 } : {}),
      }),
    ).action;

  it(
    "Medium (blunders included) and Hard don't end the turn there",
    {
      timeout: 60_000,
    },
    () => {
      const state = uncovered([COUNTER_ONLY, COUNTER_ONLY, COUNTER_ONLY]);
      for (const level of [PRESETS.medium, PRESETS.hard])
        for (let seed = 0; seed < 6; seed++)
          expect(pick(state, level, seed, 1).type).not.toBe("pass");
    },
  );

  it(
    "with three copies in hand, each held back by another rule, Hard's search still plays one (the reported hand)",
    { timeout: 60_000 },
    () => {
      const state = uncovered([COUNTER_ONLY, COUNTER_ONLY, COUNTER_ONLY]);
      const searched = (strategyNeeded: number) => {
        const { search } = decide(
          botInput(state, "P1", LISTS, seededRng("r49-three"), {
            ...difficultySettings(PRESETS.hard),
            iterations: 40,
            maxMs: 1e9,
            strategyNeeded,
          }),
        );
        return [...(search?.root.children.keys() ?? [])];
      };
      const isStrategy = (key: string) => key.startsWith("activateStrategy");
      expect(searched(0).some(isStrategy)).toBe(false);
      expect(searched(1).some(isStrategy)).toBe(true);
      expect(searched(1)).not.toContain("pass");
    },
  );

  it(
    "Hard ends its turn with two strategy cards in play; with the switch off, it ends it with none",
    {
      timeout: 60_000,
    },
    () => {
      /** Hard plays P1's turn out; how many strategy cards are in play when it ends. */
      const covered = (strategyNeeded: number) => {
        let s = uncovered([COUNTER_ONLY, COUNTER_ONLY, COUNTER_ONLY]);
        for (let i = 0; i < 20; i++) {
          const action = pick(s, PRESETS.hard, i, strategyNeeded);
          if (action.type === "pass")
            return s.players[0]?.strategyZones.filter((z) => z.length > 0)
              .length;
          s = advanceToDecision(applyAction(s, action));
        }
        throw new Error("the turn didn't end");
      };
      expect(covered(1)).toBeGreaterThanOrEqual(2);
      expect(covered(0)).toBe(0);
    },
  );
});
