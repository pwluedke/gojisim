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
 * (`wranglerPushMonsterX`) covers the Landing's use against Monster X only. With nothing but
 * Landings in hand to pay, the search decides.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 21,
  switch: "wranglerKeepLanding",
  chose:
    "the Wrangler keeps Godzilla Landing, its push for its Godzilla King cards, instead of spending it on an invasion that doesn't win",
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
    // Only while another card in hand can pay for the invasion instead.
    const otherPayment = actions.some(
      (a) => a.type === "invade" && !paidWithLanding.includes(a),
    );
    if (paidWithLanding.length === 0 || !otherPayment) return;
    for (const a of paidWithLanding) {
      if (winsNow(state, a, me)) continue;
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned.add(a);
    }
  },
});
