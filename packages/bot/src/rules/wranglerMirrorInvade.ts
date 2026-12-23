import { getCardTraits } from "@gojisim/cards";
import type { GameState, PlayerId } from "@gojisim/engine";
import { counterPlays, winsNow } from "../cardRules";
import { mark } from "../trace";
import { isWranglerDeck } from "../wranglerPlan";
import type { Decklist } from "../types";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan mirror invade";

/**
 * Whether the opponent plays a Wrangler: from their decklist when it's known, otherwise (a live
 * game, where only the bot's own list is known) from their monster in play, every card of it a red
 * Godzilla, as a Wrangler's monster deck is.
 */
export function vsWrangler(
  state: GameState,
  me: PlayerId,
  theirs: Decklist | undefined,
): boolean {
  if (theirs) return isWranglerDeck(theirs);
  const monster = state.players.find((p) => p.id !== me)?.invadingMonsterZone;
  if (!monster || monster.length === 0) return false;
  return monster.every((c) => {
    const card = state.cards[c.cardId];
    return (
      card !== undefined &&
      card.colors.includes("Red") &&
      getCardTraits(card).includes("Godzilla")
    );
  });
}

/**
 * #787 (R-111, a tester's Wrangler mirror games, Dec 22): in the Wrangler mirror every invasion up
 * (8.6) moves the bot's monster ahead and gives the opponent a free window to play battle cards and
 * bring their Godzilla King cards online first. So an invasion is removed unless it gains something
 * this turn: it wins the game now, or it's a way to this turn's counter (card rule 7's look,
 * 7.4.3). Rage discards, plays and passing stay. In the mirror #457's rule
 * (`wranglerCounteredAnyway`, which frees invasions on a turn that's countered anyway) steps aside.
 * Against other decks nothing changes.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 11,
  switch: "wranglerMirrorInvade",
  chose:
    "in the Wrangler mirror an invasion that gains nothing this turn hands the opponent a free window, so the bot plays, rages or passes instead",
  leftOut:
    "in the Wrangler mirror this invasion neither wins nor makes this turn's counter, and it hands the opponent a free window to play battle cards",
  apply({ state, actions, me, theirs, against, rescued, pruned }) {
    if (!pruned || state.pendingChoice || state.turnPlayer !== me) return;
    if (!vsWrangler(state, me, theirs)) return;
    const invasions = actions.filter(
      (a) => a.type === "invade" || a.type === "invadeFromDeck",
    );
    if (invasions.length === 0) return;
    // Only while a move other than invading or conceding is left.
    if (
      !actions.some(
        (a) =>
          a.type !== "invade" &&
          a.type !== "invadeFromDeck" &&
          a.type !== "concede",
      )
    )
      return;
    const toCounter = counterPlays(state, actions, me, true, true);
    for (const a of invasions) {
      if (winsNow(state, a, me) || toCounter.has(a)) continue;
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned.add(a);
    }
  },
});
