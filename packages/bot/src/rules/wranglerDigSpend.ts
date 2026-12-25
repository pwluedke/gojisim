import { getCardAbilities } from "@gojisim/cards";
import type { GameState } from "@gojisim/engine";
import { mark } from "../trace";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan opening dig, spend";

/** The bot's first turn: turn 1 going first, turn 2 going second (as `wranglerOpeningDig`). */
const OPENING_TURNS = 2;

/** A strategy card whose abilities are all one-shot: once used, nothing of it stays in play. */
function oneOff(card: GameState["cards"][number] | undefined): boolean {
  if (card?.type !== "Strategy") return false;
  const abilities = getCardAbilities(card.deckCardNumber).abilities;
  return (
    abilities.length > 0 &&
    abilities.every(
      (a) => (a as unknown as Record<string, unknown>)["kind"] !== "continuous",
    )
  );
}

/**
 * #838 (R-126, Ian's Wrangler mirror, Dec 24): the opening dig (#788) runs to the end. On the
 * bot's first turn with no battle card it can play (Godzilla, King of the Monsters without a
 * Landing isn't one), a one-off strategy card in hand (Godzilla's Bite EPR-005) is spent, freed
 * from card rules 22 and 22b, and every monster card goes to rage (3.4.5). The dig outranks
 * `wranglerConserveRage`, which argued against the last rage discards and freed the pass. Runs
 * after it.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 17,
  switch: "wranglerDigSpend",
  chose:
    "an opening hand with no battle card to play isn't a plan: spend its one-off strategy card and rage every monster card",
  leftOut:
    "an opening hand with no battle card to play isn't a plan: its one-off strategy card and monster cards are spent before the turn ends",
  apply({ state, actions, me, against, rescued, pruned, options }) {
    if (options?.openingDig === false) return;
    if (state.pendingChoice || state.turnPlayer !== me) return;
    if (state.turn > OPENING_TURNS) return;
    if (actions.some((a) => a.type === "playBattle")) return;
    const player = state.players.find((p) => p.id === me);
    if (!player) return;
    const spend = actions.filter((a) => {
      if (a.type === "gainRage") return true;
      if (a.type !== "activateStrategy") return false;
      const card = player.hand.find((c) => c.instanceId === a.cardInstanceId);
      return oneOff(card ? state.cards[card.cardId] : undefined);
    });
    if (spend.length === 0) return;
    for (const a of spend) {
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
