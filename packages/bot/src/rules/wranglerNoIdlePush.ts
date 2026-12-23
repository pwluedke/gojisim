import type { Action } from "@gojisim/engine";
import { pushesIntoCounter } from "../cardRules";
import { mark } from "../trace";
import { LANDING } from "../wranglerPlanV2";
import { rulesNameOf, rulesNameOfId } from "../rulesName";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan no idle push";

/**
 * #796 (R-115, a tester's Wrangler mirror, game a0d2225e turn 3): Godzilla Landing is the
 * Wrangler's engine for turning its Kings into counters, never a way to cycle the hand. A Landing
 * push (5.13.1) that card rule 42 finds idle (no counter made or in reach after it this turn) is
 * removed, not just argued against, #535's mill chance (a push one rage short of the counter,
 * betting on the mill) included: #789's tester called that line a half-commit. It stays against
 * Monster X while #733's push rule (`wranglerPushMonsterX`) is on: that push is a plan of its own.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 16,
  switch: "wranglerNoIdlePush",
  chose:
    "the Wrangler plays Godzilla Landing, its engine for later counters, only when this turn's counter follows",
  leftOut:
    "this Godzilla Landing push leads to no counter this turn: the Landing isn't a way to cycle the hand",
  apply({ state, actions, me, theirs, against, rescued, pruned, options }) {
    if (!pruned || state.pendingChoice || state.turnPlayer !== me) return;
    const player = state.players.find((p) => p.id === me);
    const opponent = state.players.find((p) => p.id !== me);
    if (!player || !opponent) return;
    const isLanding = (a: Action) =>
      a.type === "activateStrategy" &&
      state.cards[
        player.hand.find((c) => c.instanceId === a.cardInstanceId)?.cardId ?? -1
      ]?.deckCardNumber === LANDING;
    const idle = pushesIntoCounter(state, actions, me).idle.filter(isLanding);
    if (idle.length === 0) return;
    const monsterX =
      theirs?.monsterDeck.some((c) => rulesNameOf(c) === "Monster X") ??
      opponent.invadingMonsterZone.some(
        (c) => rulesNameOfId(state, c.cardId) === "Monster X",
      );
    if (monsterX && options?.pushMonsterX !== false) return;
    for (const a of idle) {
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned.add(a);
    }
  },
});
