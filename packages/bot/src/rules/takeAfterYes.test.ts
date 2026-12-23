import {
  type Action,
  advanceToDecision,
  applyAction,
  type GameState,
  getLegalActions,
  type PlayerState,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead } from "../cardRules";
import { adder, real, STARTERS, toP1Turn } from "../testkit/cards";

/**
 * P1's turn with a Monster X EBP04-047 in zone 2 and `deck` on top of its deck; its main phase
 * begins again (7.3.1), the Evolution asks (10.5.4), P1 says Yes, and the deck search (12.6.2)
 * is the pending choice.
 */
function search(deck: string[]): { s: GameState; legal: Action[] } {
  const add = adder("y", 985000);
  const state = toP1Turn("take-after-yes", STARTERS());
  const p1 = state.players[0] as PlayerState;
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
  // Zone 2: off the zone of P1's own monster, which would crush it (11.3).
  p1.zones[2] = [[add(state, real("EBP04-047"), "P1")]];
  p1.deck = deck.map((n) => add(state, real(n), "P1"));
  const asked = advanceToDecision({ ...state, step: "7.3.1" });
  const yes = getLegalActions(asked, "P1").find(
    (a) => a.type === "choose" && a.optionId === "yes",
  );
  if (!yes) throw new Error("no Evolution prompt");
  const s = advanceToDecision(applyAction(asked, yes));
  return { s, legal: getLegalActions(s, "P1") };
}

const picks = (legal: Action[], dead: Set<Action>) =>
  legal
    .filter((a) => a.type === "choose" && !dead.has(a))
    .map((a) =>
      a.type === "choose" && a.optionId === "done" ? "done" : "card",
    );

describe("card rule 38 (#566, a tester's record d8e97483 move 31): after Yes to an Evolution, its deck search takes a card (10.5.4, 12.6.2, 5.8.1.2)", () => {
  it("finding nothing is removed while Kaizer Ghidorah EBP04-068 can be taken; with the switch off, nothing is removed", () => {
    const { s, legal } = search(["EBP04-068", "EBP04-038", "EBP04-038"]);
    expect(s.pendingChoice?.rule).toBe("12.6.2");
    expect(picks(legal, new Set())).toEqual(["card", "done"]);
    expect(
      picks(
        legal,
        cardRulesDead(s, legal, "P1", undefined, { takeAfterYes: true }),
      ),
    ).toEqual(["card"]);
    expect(
      picks(
        legal,
        // #804's `counterWayKeep` off too: rule 7 keeps the take for a counter (it agrees).
        cardRulesDead(s, legal, "P1", undefined, {
          takeAfterYes: false,
          counterWayKeep: false,
        }),
      ),
    ).toEqual(["card", "done"]);
  });

  it("with no card to take, the search finds nothing without a choice, so the rule has nothing to remove", () => {
    const { s, legal } = search(["EBP04-038", "EBP04-038", "EBP04-038"]);
    // No Kaizer Ghidorah: no search choice (5.8.1.2); the turn goes on to P1's play timing.
    expect(s.pendingChoice).toBeFalsy();
    expect(legal.some((a) => a.type === "pass")).toBe(true);
  });
});
