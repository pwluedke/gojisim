import { counters } from "../rules";
import { mark } from "../trace";
import { defineRule } from "./defineRule";
import { vsWrangler } from "./wranglerConserveRage";

const ID = "Wrangler plan no-plan rage";

/** After the bot's first turn (turn 1 or 2 is `wranglerDigSpend`'s). */
const OPENING_TURNS = 2;
/** Godzilla (2004) EBP01-008: the monster card plan v2.3 keeps (`wranglerV23`). */
const G2004 = "EBP01-008";
/** Godzilla (2001) EBP03-004: held while their GAM can reset rage (`wranglerHold2001`). */
const G2001 = "EBP03-004";

/**
 * #841 (R-128, Ian's Wrangler mirror, turn 4): conserving rage is for a hand with something better
 * to do with its cards. After the bot's first turn, in the Wrangler mirror, with no battle card it
 * can play and no counter made, its spare monster cards go to rage (3.4.5): every rage discard of a
 * monster card the plan doesn't keep (Godzilla (2004) under plan v2.3, Godzilla (2001) under hold
 * 2001) is freed, and passing waits while one is left. Godzilla Against Mechagodzilla EBP01-073
 * gets its fuel. Runs after `wranglerConserveRage`, which argued against them and freed the pass.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 19,
  switch: "wranglerNoPlanRage",
  chose:
    "a hand with no battle card to play has nothing to save rage for: its spare monster cards go to rage",
  leftOut:
    "a hand with no battle card to play has nothing to save rage for: spare monster cards go to rage before passing",
  apply({ state, actions, me, theirs, against, rescued, pruned, options }) {
    if (state.pendingChoice || state.turnPlayer !== me) return;
    if (state.turn <= OPENING_TURNS) return;
    if (!vsWrangler(state, me, theirs)) return;
    if (!actions.some((a) => a.type === "pass")) return;
    if (actions.some((a) => a.type === "playBattle")) return;
    if (counters(state, me)) return;
    const player = state.players.find((p) => p.id === me);
    if (!player) return;
    const keep = new Set<string>();
    if (options?.v23 !== false) keep.add(G2004);
    if (options?.hold2001 !== false) keep.add(G2001);
    const spare = actions.filter((a) => {
      if (a.type !== "gainRage") return false;
      const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
      const card = c ? state.cards[c.cardId] : undefined;
      return card?.type === "Monster" && !keep.has(card.deckCardNumber);
    });
    if (spare.length === 0) return;
    for (const a of spare) {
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
