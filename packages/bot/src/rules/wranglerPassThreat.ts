import { type Card, getCardAbilities } from "@gojisim/cards";
import {
  type GameState,
  getThreat,
  isBattle,
  type PlayerState,
} from "@gojisim/engine";
import { counters } from "../rules";
import { mark } from "../trace";
import { defineRule } from "./defineRule";
import { vsWrangler } from "./wranglerConserveRage";

const ID = "Wrangler plan pass threat";

/** A rage (a discard, or a monster card stacked) adds 5,000 threat (3.4.5). */
const RAGE_THREAT = 5000;
/** How far the opponent can push the monster next turn: Godzilla Landing, then Godzilla (2004)'s [enter]. */
const PUSH_REACH = 2;
/** Rage counted for a card whose counter power grows with its master's rage (3 is a Wrangler's usual top). */
const THEIR_RAGE = 3;

/**
 * The most counter power one battle card can have: its printed power plus each counter power bonus
 * of its own, its condition taken as met (Godzilla (2023) ESC01-004: 5,000, +5,000 at 3 rage).
 */
function oneCardPower(card: Card): number {
  let power = card.counterOrThreat ?? 0;
  for (const a of getCardAbilities(card.deckCardNumber).abilities) {
    if (a.kind !== "continuous" || !("modifiers" in a)) continue;
    for (const m of a.modifiers as readonly Record<string, unknown>[]) {
      if (m["stat"] !== "counterPower") continue;
      const target = m["target"] as Record<string, unknown> | undefined;
      if (target?.["this"] !== true) continue;
      const amount = m["amount"];
      if (typeof amount === "number") power += amount;
      else if (amount && typeof amount === "object" && "times" in amount)
        power += Number((amount as { times: number }).times) * THEIR_RAGE;
    }
  }
  return power;
}

/** The rank a battle card is played at: an awakening's reduction counts once its gate zone is reached. */
function playRank(card: Card, theirZone: number): number {
  let rank = card.rank ?? 0;
  for (const a of getCardAbilities(card.deckCardNumber).abilities) {
    const r = a as unknown as {
      kind: string;
      gates?: { gate: string; zone?: number }[];
      rankReduction?: number;
    };
    if (r.kind !== "playRule" || !r.rankReduction) continue;
    if (
      (r.gates ?? []).every(
        (g) => g.gate !== "awakening" || theirZone >= (g.zone ?? 9),
      )
    )
      rank -= r.rankReduction;
  }
  return rank;
}

/** The strongest one-card counter the opponent can play next turn after pushing `player`'s monster. */
function oneCardCounter(
  state: GameState,
  player: PlayerState,
  opponent: PlayerState,
  deck: readonly Card[],
): number {
  const zone = Math.min(8, (player.monsterPosition ?? 1) + PUSH_REACH);
  let best = 0;
  for (const card of deck) {
    if (!isBattle(card)) continue;
    // A battle card is played at rank up to the zone the other player's monster occupies (8.2.1).
    if (playRank(card, opponent.monsterPosition ?? 1) > zone) continue;
    best = Math.max(best, oneCardPower(card));
  }
  return best;
}

/**
 * #839 (R-127, Ian's Wrangler mirror, turn 7): passing is a move. The bot's rage lasts until its
 * next start phase (7.2.4), so a rage now is threat through the opponent's turn. In the Wrangler
 * mirror, with no counter made, if the opponent can push the monster forward (Godzilla Landing,
 * Godzilla (2004)) into a zone where one battle card's counter power meets its threat (7.4.3,
 * 8.2.1), and the rage in hand can lift the threat past it, every rage discard is freed and
 * passing waits until it's past. Runs after `wranglerConserveRage`, which kept the cards.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 18,
  switch: "wranglerPassThreat",
  chose:
    "before passing, raise the threat past a one-card counter the opponent could make after pushing the monster forward",
  leftOut:
    "passing here leaves a threat one battle card can counter after a push: raise it first",
  apply({ state, actions, me, own, theirs, against, rescued, pruned }) {
    if (state.pendingChoice || state.turnPlayer !== me) return;
    if (!vsWrangler(state, me, theirs)) return;
    if (!actions.some((a) => a.type === "pass")) return;
    const rages = actions.filter((a) => a.type === "gainRage");
    if (rages.length === 0 || counters(state, me)) return;
    const player = state.players.find((p) => p.id === me);
    const opponent = state.players.find((p) => p.id !== me);
    const deck = (theirs ?? own)?.mainDeck;
    if (!player || !opponent || !deck) return;
    const bound = oneCardCounter(state, player, opponent, deck);
    const threat = getThreat(state, me);
    if (threat > bound) return;
    const monsters = player.hand.filter(
      (c) => state.cards[c.cardId]?.type === "Monster",
    ).length;
    if (threat + RAGE_THREAT * monsters <= bound) return;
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
