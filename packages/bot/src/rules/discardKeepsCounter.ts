import {
  advanceToDecision,
  type Action,
  applyAction,
  type GameState,
  type PlayerId,
} from "@gojisim/engine";
import { getLegalActions } from "../legal";
import { counters } from "../rules";
import { defineRule } from "./defineRule";

/** The plays that can make this turn's counter one step later (card rule 20's reach). */
const PLAYS = new Set<Action["type"]>([
  "playBattle",
  "playMonster",
  "activateStrategy",
]);

/**
 * Whether, after `state`, a single play of `me`'s makes this turn's counter (7.4.3). `null` when
 * the state isn't `me`'s own main-phase decision (another choice comes first): the look stops.
 */
function playMakesCounter(state: GameState, me: PlayerId): boolean | null {
  if (state.result || state.pendingChoice || state.turnPlayer !== me)
    return null;
  if (counters(state, me)) return true;
  for (const a of getLegalActions(state, me)) {
    if (!PLAYS.has(a.type)) continue;
    try {
      if (counters(advanceToDecision(applyAction(state, a)), me)) return true;
    } catch {
      // A play that can't be applied here makes nothing.
    }
  }
  return false;
}

/**
 * Card rule 37 (#477, a tester's record 25b7bba0 move 8): at a discard pick from your hand (5.7.1)
 * on your turn, without this turn's counter made, don't discard the card your counter needs: an
 * option after which no single play makes this turn's counter (7.4.3) is removed, while another
 * option leaves one. (There, Battra (Larva) was the only battle card the bot could play, 8.2.1, and
 * the only one that made the counter; a Tangler tiebreak discarded it as the cheapest.)
 */
export default defineRule({
  id: "card rule 37",
  where: "cardRulesDead",
  order: 10,
  switch: "discardKeepsCounter",
  chose:
    "the card it keeps is the one that makes this turn's counter, so another card goes instead",
  leftOut:
    "discarding that card gives up this turn's counter: it's the play that makes it",
  apply({ state, actions, me }) {
    const choice = state.pendingChoice;
    if (
      !choice ||
      choice.player !== me ||
      choice.rule !== "5.7.1" ||
      state.turnPlayer !== me ||
      counters(state, me)
    )
      return [];
    const picks = actions.filter((a) => a.type === "choose");
    const keeps = new Map<Action, boolean>();
    for (const a of picks) {
      let after: GameState;
      try {
        after = advanceToDecision(applyAction(state, a));
      } catch {
        return [];
      }
      const made = playMakesCounter(after, me);
      // Another choice before the main phase: too far to look, so the rule stays out.
      if (made === null) return [];
      keeps.set(a, made);
    }
    const kept = picks.filter((a) => keeps.get(a));
    if (kept.length === 0 || kept.length === picks.length) return [];
    return picks.filter((a) => !keeps.get(a));
  },
});
