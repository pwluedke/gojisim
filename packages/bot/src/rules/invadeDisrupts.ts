import {
  type Action,
  counterPowerOf,
  type GameState,
  getThreat,
  type PlayerId,
} from "@gojisim/engine";
import { playOut } from "../mxPlan";
import { defineRule } from "./defineRule";

/**
 * The invasions that strip the opponent (#448): played out (its choices on their first option),
 * the invasion destroys battle cards of theirs by an ability (not the crush of the zone it enters,
 * 11.3, which any invasion does) or makes them discard from hand, and takes away their counter:
 * their counter power reached your threat before and falls below it after (7.4.3), with the game
 * not lost.
 */
export function disruptingInvasions(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const them = state.players.find((p) => p.id !== me);
  if (!them) return [];
  // Only an invasion that takes away a counter they have.
  if (counterPowerOf(state, them) < getThreat(state, me)) return [];
  const seen = state.log.at(-1)?.seq ?? -1;
  return actions.filter((a) => {
    if (a.type !== "invade" && a.type !== "invadeFromDeck") return false;
    const after = playOut(state, a);
    if (!after || (after.result && after.result.winner !== me)) return false;
    const theirs = after.players.find((p) => p.id !== me);
    if (!theirs) return false;
    const stripped = after.log.some(
      (e) =>
        e.seq > seen &&
        e.player === them.id &&
        ((e.type === "destroy" && e.payload["rule"] !== "11.3") ||
          e.type === "discard"),
    );
    return stripped && counterPowerOf(after, theirs) < getThreat(after, me);
  });
}

/**
 * Card rule 39 (#448, a tester's record 330ee5c5 move 57): on your turn, an invasion whose
 * [invading] ability strips the opponent (destroys battle cards of theirs or cuts their hand) and
 * takes away their counter (their counter power reached your threat and falls below it) is taken: every other move is removed, and card
 * rule 7's ways to make your own counter stand down (`outranksRule7`), since their counter is gone.
 * (There, a rank IV Thousand-Year Dragon King Ghidorah EBP03-029 with 7 cards under it could
 * destroy every battle card; the bot made its own counter instead, and the opponent rebuilt theirs
 * from a full hand.)
 */
export default defineRule({
  id: "card rule 39",
  where: "cardRulesDead",
  order: 10,
  switch: "invadeDisrupts",
  outranksRule7: true,
  chose:
    "this invasion strips the opponent's board or hand and leaves them without the counter power to counter you",
  leftOut:
    "an invasion that strips the opponent and leaves them unable to counter you comes first",
  apply({ state, actions, me }) {
    if (state.pendingChoice || state.turnPlayer !== me || state.result)
      return [];
    const taken = new Set(disruptingInvasions(state, actions, me));
    if (taken.size === 0) return [];
    return actions.filter((a) => !taken.has(a) && a.type !== "concede");
  },
});
