import { winsNow } from "../cardRules";
import { mark } from "../trace";
import { LANDING } from "../wranglerPlanV2";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan keep Landing";

/**
 * #786 (R-110, a tester's Wrangler mirror, Dec 22): the Wrangler never pays an invasion (8.6) with
 * Godzilla Landing EBP01-030, against any deck, unless that invasion wins the game now. The
 * Landing is the plan's push (5.13.1): it brings their monster to zone 7, where the Godzilla King
 * cards come online, so spending it as fodder early costs the deck its mid-game. #733's rule
 * (`wranglerPushMonsterX`) covers the Landing's use against Monster X only.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 21,
  switch: "wranglerKeepLanding",
  chose:
    "Godzilla Landing is the Wrangler's push for its Godzilla King cards, so it isn't spent paying for an invasion that doesn't win",
  leftOut:
    "this invasion would pay with Godzilla Landing, the Wrangler's push for its Godzilla King cards, and it doesn't win the game",
  apply({ state, actions, me, against, rescued, pruned }) {
    if (!pruned || state.pendingChoice || state.turnPlayer !== me) return;
    const player = state.players.find((p) => p.id === me);
    if (!player) return;
    const paidWithLanding = actions.filter(
      (a) =>
        a.type === "invade" &&
        state.cards[
          player.hand.find((c) => c.instanceId === a.cardInstanceId)?.cardId ??
            -1
        ]?.deckCardNumber === LANDING,
    );
    // Only while something else is left to do.
    if (
      paidWithLanding.length === 0 ||
      paidWithLanding.length === actions.length
    )
      return;
    for (const a of paidWithLanding) {
      if (winsNow(state, a, me)) continue;
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned.add(a);
    }
  },
});
