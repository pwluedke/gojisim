import { getCardTraits } from "@gojisim/cards";
import { advanceToDecision, applyAction } from "@gojisim/engine";
import { winsNow } from "../cardRules";
import { counters } from "../rules";
import { mark } from "../trace";
import { LANDING } from "../wranglerPlanV2";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan no zone 7";

/** The zone a Godzilla Landing push moves the bot's monster out of, into zone 8. */
const PUSHED_FROM = 7;
/** The bot's monster advances once more at the end of its turn (11.3). */
const END_ADVANCE = 1;

/**
 * #789 (R-113, a tester's Wrangler mirror, game af1feb46 turn 11): with the opponent's monster in
 * zone 8 and not countered, against a deck with Godzilla Landing, the Wrangler doesn't invade
 * (8.6) so that its turn ends in zone 7 (the invasion's advance plus the end phase's, 11.3): their Landing pushes its monster on into zone 8 (5.13.1), where it becomes
 * their removal. An invasion that wins now still goes. The opponent's deck counts as a Landing
 * deck when its list (known) holds a Landing, or (a live game) when their monster in play is all
 * red Godzilla, as a Wrangler's is.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 14,
  switch: "wranglerNoZone7",
  chose:
    "with their monster in zone 8 and a Godzilla Landing in their deck, it doesn't step into zone 7, where the Landing pushes it on into zone 8",
  leftOut:
    "this invasion ends in zone 7 with their monster in zone 8 uncountered, and their Godzilla Landing would push it on into zone 8",
  apply({ state, actions, me, theirs, against, rescued, pruned }) {
    if (!pruned || state.pendingChoice || state.turnPlayer !== me) return;
    const opponent = state.players.find((p) => p.id !== me);
    if (!opponent || opponent.monsterPosition !== 8 || counters(state, me))
      return;
    const landingDeck = theirs
      ? theirs.mainDeck.some((c) => c.deckCardNumber === LANDING)
      : opponent.invadingMonsterZone.length > 0 &&
        opponent.invadingMonsterZone.every((c) => {
          const card = state.cards[c.cardId];
          return (
            card !== undefined &&
            card.colors.includes("Red") &&
            getCardTraits(card).includes("Godzilla")
          );
        });
    if (!landingDeck) return;
    for (const a of actions) {
      if (a.type !== "invade" && a.type !== "invadeFromDeck") continue;
      if (winsNow(state, a, me)) continue;
      let at: number | null | undefined;
      try {
        at = advanceToDecision(applyAction(state, a)).players.find(
          (p) => p.id === me,
        )?.monsterPosition;
      } catch {
        continue;
      }
      if (typeof at !== "number" || at + END_ADVANCE !== PUSHED_FROM) continue;
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned.add(a);
    }
  },
});
