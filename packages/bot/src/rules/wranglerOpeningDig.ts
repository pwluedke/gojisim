import { mark } from "../trace";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan opening dig";

/** The bot's first turn: turn 1 going first, turn 2 going second. */
const OPENING_TURNS = 2;

/**
 * #788 (R-112, a tester's Wrangler mirror, Dec 22): on the bot's first turn, with no battle card it
 * can play, the hand isn't a plan. Every monster card goes to rage (3.4.5), so the turn builds
 * rage toward the deck's thresholds and the hand empties for battle cards to come. Rage discards
 * are freed from the holds that keep monster cards (play rule 2, card rule 14, the plan's own
 * keep of Godzilla (2004)), and passing waits while a monster card can still be raged.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 12,
  switch: "wranglerOpeningDig",
  chose:
    "an opening hand with no battle card to play isn't a plan, so its monster cards go to rage",
  leftOut:
    "an opening hand with no battle card to play isn't a plan: its monster cards go to rage before the turn ends",
  apply({ state, actions, me, against, rescued, pruned }) {
    if (state.pendingChoice || state.turnPlayer !== me) return;
    if (state.turn > OPENING_TURNS) return;
    if (actions.some((a) => a.type === "playBattle")) return;
    const rages = actions.filter((a) => a.type === "gainRage");
    if (rages.length === 0) return;
    for (const a of rages) {
      against.delete(a);
      pruned?.delete(a);
      mark(rescued, a, ID, "freed");
    }
    for (const a of actions) {
      if (a.type !== "pass") continue;
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned?.add(a);
    }
  },
});
