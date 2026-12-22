import type { Action } from "@gojisim/engine";
import { counterPlays, winsNow } from "../cardRules";
import { counters } from "../rules";
import { mark } from "../trace";
import { LANDING } from "../wranglerPlanV2";
import { counteredAnyway } from "./wranglerCounteredAnyway";
import { defineRule } from "./defineRule";
import { rulesNameOf, rulesNameOfId } from "../rulesName";

const ID = "Wrangler plan push Monster X";

/** Pushed from zone 5 to 6, their monster still can't win on its next turn; from zone 7 it can. */
const PUSH_UP_TO = 5;

/**
 * #733 (R-96, a tester's record 379ccdd1 move 20): against Monster X only, on a turn the opponent
 * counters whatever the bot does (#457's look) and the bot has no counter of its own, it plays one
 * Godzilla Landing to push their monster (5.13.1) and doesn't invade that turn (8.6). An invasion
 * that wins now still goes first.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 20,
  switch: "wranglerPushMonsterX",
  chose:
    "against Monster X, a turn that gets countered anyway is better spent pushing their monster with Godzilla Landing than invading",
  leftOut:
    "against Monster X, this turn goes to pushing their monster with Godzilla Landing, not to invading",
  apply({ state, actions, me, theirs, against, rescued, pruned }) {
    if (!pruned || state.pendingChoice || state.turnPlayer !== me) return;
    const player = state.players.find((p) => p.id === me);
    const opponent = state.players.find((p) => p.id !== me);
    if (!player || !opponent) return;
    const monsterX =
      theirs?.monsterDeck.some((c) => rulesNameOf(c) === "Monster X") ??
      opponent.invadingMonsterZone.some(
        (c) => rulesNameOfId(state, c.cardId) === "Monster X",
      );
    if (!monsterX) return;
    const invasions = actions.filter(
      (a) => a.type === "invade" || a.type === "invadeFromDeck",
    );
    if (invasions.length === 0 || invasions.some((a) => winsNow(state, a, me)))
      return;
    const pushed = player.strategyZones.some((zone) =>
      zone.some(
        (p) =>
          p.placedOnTurn === state.turn &&
          state.cards[p.card.cardId]?.deckCardNumber === LANDING,
      ),
    );
    const landings = actions.filter(
      (a) =>
        a.type === "activateStrategy" &&
        state.cards[
          player.hand.find((c) => c.instanceId === a.cardInstanceId)?.cardId ??
            -1
        ]?.deckCardNumber === LANDING,
    );
    if (!pushed && landings.length === 0) return;
    // With a counter made or in reach this turn, the counter rules decide.
    if (counters(state, me) || counterPlays(state, actions, me, true).size > 0)
      return;
    const drop = (a: Action) => {
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned.add(a);
    };
    if (pushed) {
      invasions.forEach(drop);
      return;
    }
    if (
      (opponent.monsterPosition ?? 8) > PUSH_UP_TO ||
      !counteredAnyway(state, actions, me)
    )
      return;
    for (const a of actions)
      if (landings.includes(a)) {
        against.delete(a);
        pruned.delete(a);
        mark(rescued, a, ID, "freed");
      } else if (a.type !== "concede") drop(a);
  },
});
