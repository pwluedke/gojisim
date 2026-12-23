import type { GameState } from "@gojisim/engine";
import { counterPlays } from "../cardRules";
import { counters } from "../rules";
import { mark } from "../trace";
import { LANDING, MILL_MONSTER, MILL_ODDS } from "../wranglerPlanV2";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan commit to the counter";

/**
 * #789 (R-113, a tester's Wrangler mirror, game 3e1f8ee5 turn 9): commit or conserve. Once the
 * Wrangler has pushed with Godzilla Landing this turn (5.13.1) and the counter is still in reach
 * this turn (card rule 7's look, or with the rage the rank I Godzilla (1954)'s counter-phase mill
 * adds, as #535's mill chance counts it), it doesn't end the turn: passing is removed, so the
 * rage the counter needs gets paid instead of leaving the push spent for nothing (7.4.3).
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 13,
  switch: "wranglerCommitCounter",
  chose:
    "this turn already paid for a push toward the counter, so it finishes the counter instead of stopping short",
  leftOut:
    "this turn already paid for a push toward the counter and the counter is still in reach, so it doesn't end the turn short of it",
  apply({ state, actions, me, against, rescued, pruned }) {
    if (!pruned || state.pendingChoice || state.turnPlayer !== me) return;
    const player = state.players.find((p) => p.id === me);
    if (!player || counters(state, me)) return;
    const pushed = player.strategyZones.some((zone) =>
      zone.some(
        (p) =>
          p.placedOnTurn === state.turn &&
          state.cards[p.card.cardId]?.deckCardNumber === LANDING,
      ),
    );
    if (!pushed) return;
    let ways = counterPlays(state, actions, me, true, true);
    const millTop =
      state.cards[player.invadingMonsterZone.at(-1)?.cardId ?? -1]
        ?.deckCardNumber === MILL_MONSTER;
    if (ways.size === 0 && millTop && player.deck.length > 0) {
      const odds =
        player.deck.filter((c) => state.cards[c.cardId]?.type === "Monster")
          .length / player.deck.length;
      if (odds >= MILL_ODDS) {
        const plus = JSON.parse(JSON.stringify(state)) as GameState;
        const mine = plus.players.find((p) => p.id === me);
        if (mine) mine.rage += 1;
        ways = counterPlays(plus, actions, me, true, true);
      }
    }
    if (ways.size === 0) return;
    for (const a of actions) {
      if (a.type !== "pass") continue;
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned.add(a);
    }
  },
});
