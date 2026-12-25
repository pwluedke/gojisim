import { getCardTraits } from "@gojisim/cards";
import {
  counterPowerOf,
  type GameState,
  getThreat,
  isBattle,
  type PlayerId,
} from "@gojisim/engine";
import { counterPlays } from "../cardRules";
import { counters } from "../rules";
import { mark } from "../trace";
import { DESPAIR } from "../wranglerPlan";
import { KING, LANDING } from "../wranglerPlanV2";
import type { Decklist } from "../types";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan conserve rage";

/** At 3 rage a Wrangler's Kings in zones 1 to 5 can't be destroyed (Monarch, Dec 3). */
const KING_RAGE = 3;
/** Despair needs 2 rage. */
const DESPAIR_RAGE = 2;
/** A rage (a discard, or a monster card stacked) adds 5,000 threat (3.4.5). */
const RAGE_THREAT = 5000;

/** The opponent plays a Wrangler: their known list, or live their monster in play all red Godzilla. */
export function vsWrangler(
  state: GameState,
  me: PlayerId,
  theirs: Decklist | undefined,
): boolean {
  if (theirs)
    return theirs.monsterDeck.every(
      (c) => c.colors.includes("Red") && getCardTraits(c).includes("Godzilla"),
    );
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
 * #789 (R-113, a tester's Wrangler mirror, game 2d78d063 turn 10): commit or conserve, for rage. In
 * the Wrangler mirror, with no counter made or in reach (card rule 7's look), a rage this turn is
 * paid only when the total buys a result this turn: 3 rage with a King on the board or in hand, 2
 * with Despair and a battle card of theirs to hit, or a threat over their counter power (7.4.3).
 * In reach (each monster card in hand is one more rage, discarded or stacked, 3.4.5): every rage
 * discard is freed (Godzilla (2004) too) and passing waits until it's bought. Out of reach: rage
 * discards are removed, so the cards are kept. A turn that has pushed with Godzilla Landing is
 * `wranglerCommitCounter`'s to decide.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 15,
  switch: "wranglerConserveRage",
  chose:
    "in the Wrangler mirror, rage is paid only when this turn's total buys a result, and then all the way to it",
  leftOut:
    "in the Wrangler mirror, this rage doesn't buy a result this turn (or stops short of the one in reach)",
  apply({ state, actions, me, theirs, against, rescued, pruned }) {
    if (!pruned || state.pendingChoice || state.turnPlayer !== me) return;
    if (!vsWrangler(state, me, theirs)) return;
    const player = state.players.find((p) => p.id === me);
    const opponent = state.players.find((p) => p.id !== me);
    if (!player || !opponent) return;
    const rages = actions.filter((a) => a.type === "gainRage");
    if (rages.length === 0) return;
    if (
      counters(state, me) ||
      counterPlays(state, actions, me, true, true).size > 0
    )
      return;
    const pushed = player.strategyZones.some((zone) =>
      zone.some(
        (p) =>
          p.placedOnTurn === state.turn &&
          state.cards[p.card.cardId]?.deckCardNumber === LANDING,
      ),
    );
    if (pushed) return;
    const number = (cardId: number) => state.cards[cardId]?.deckCardNumber;
    const monsters = player.hand.filter(
      (c) => state.cards[c.cardId]?.type === "Monster",
    ).length;
    const reach = player.rage + monsters;
    const king =
      player.hand.some((c) => number(c.cardId) === KING) ||
      Object.values(player.zones).some((stacks) =>
        stacks.some((s) => number(s.at(-1)?.cardId ?? -1) === KING),
      );
    const despair =
      player.hand.some((c) => number(c.cardId) === DESPAIR) &&
      Object.values(opponent.zones).some((stacks) =>
        stacks.some((s) => {
          const top = s.at(-1);
          return top !== undefined && isBattle(state.cards[top.cardId]);
        }),
      );
    const targets: number[] = [];
    if (king && player.rage < KING_RAGE) targets.push(KING_RAGE);
    if (despair && player.rage < DESPAIR_RAGE) targets.push(DESPAIR_RAGE);
    // The rage that lifts the threat over their counter power, if any is in reach.
    const theirPower = counterPowerOf(state, opponent);
    const threat = getThreat(state, me);
    if (threat <= theirPower) {
      const needed = Math.floor((theirPower - threat) / RAGE_THREAT) + 1;
      targets.push(player.rage + needed);
    }
    const target = targets
      .filter((t) => t > player.rage && t <= reach)
      .sort((a, b) => a - b)[0];
    if (target !== undefined) {
      for (const a of rages) {
        against.delete(a);
        pruned.delete(a);
        mark(rescued, a, ID, "freed");
      }
      for (const a of actions)
        if (a.type === "pass") {
          mark(against, a, ID, "against");
          rescued.delete(a);
          pruned.add(a);
        }
      return;
    }
    for (const a of rages) {
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned.add(a);
    }
    for (const a of actions)
      if (a.type === "pass") {
        against.delete(a);
        pruned.delete(a);
        mark(rescued, a, ID, "freed");
      }
  },
});
