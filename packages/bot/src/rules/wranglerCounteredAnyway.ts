import {
  advanceToDecision,
  type Action,
  applyAction,
  counterPowerOf,
  type GameState,
  getThreat,
  isBattle,
  type PlayerState,
} from "@gojisim/engine";
import { REMOVAL_PRICE } from "../cardRules";
import { mark } from "../trace";
import { DESPAIR } from "../wranglerPlan";
import { vsWrangler } from "./wranglerMirrorInvade";
import { KING } from "../wranglerPlanV2";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan countered anyway";

/** A rage discard adds 5,000 threat (3.4.5). */
const RAGE_THREAT = 5000;
/** At 3 rage a Wrangler's Kings in zones 1 to 5 can't be destroyed (Monarch, Dec 3). */
const KING_RAGE = 3;
/** Despair needs 2 rage. */
const DESPAIR_RAGE = 2;

const numberOf = (state: GameState, cardId: number) =>
  state.cards[cardId]?.deckCardNumber;

/** Monster cards in hand: each one can go to rage this turn. */
const monstersInHand = (state: GameState, player: PlayerState) =>
  player.hand.filter((c) => state.cards[c.cardId]?.type === "Monster").length;

/**
 * The highest threat `me` can reach this turn (7.4.3's other side): its threat now or after its
 * best monster play, plus 5,000 for each monster card still in hand to rage (3.4.5).
 */
function highestThreat(
  state: GameState,
  actions: readonly Action[],
  me: string,
): number {
  const player = state.players.find((p) => p.id === me);
  if (!player) return 0;
  const rages = monstersInHand(state, player);
  let best = getThreat(state, me) + rages * RAGE_THREAT;
  for (const a of actions) {
    if (a.type !== "playMonster") continue;
    try {
      const after = advanceToDecision(applyAction(state, a));
      // The played card leaves the hand, so one rage fewer.
      best = Math.max(
        best,
        getThreat(after, me) + Math.max(0, rages - 1) * RAGE_THREAT,
      );
    } catch {
      // An action that can't be applied here doesn't raise the threat.
    }
  }
  return best;
}

/**
 * Whether the opponent counters `me` this turn whatever it does (7.4.3), with nothing to gain from
 * rage first: no removal card that could lower their counter power, and no rage threshold in reach
 * that matters to a Wrangler.
 */
export function counteredAnyway(
  state: GameState,
  actions: readonly Action[],
  me: string,
): boolean {
  const player = state.players.find((p) => p.id === me);
  const opponent = state.players.find((p) => p.id !== me);
  if (!player || !opponent) return false;
  // Countered anyway (7.4.3).
  if (counterPowerOf(state, opponent) < highestThreat(state, actions, me))
    return false;
  // A removal card the bot can use now could lower their counter power.
  const removal = new Set([...Object.keys(REMOVAL_PRICE), DESPAIR]);
  if (
    actions.some(
      (a) =>
        a.type === "activateStrategy" &&
        removal.has(
          numberOf(
            state,
            player.hand.find((h) => h.instanceId === a.cardInstanceId)
              ?.cardId ?? -1,
          ) ?? "",
        ),
    )
  )
    return false;
  // Rage still matters to a Wrangler at its thresholds.
  const reach = player.rage + monstersInHand(state, player);
  const king =
    player.hand.some((c) => numberOf(state, c.cardId) === KING) ||
    Object.values(player.zones).some((stacks) =>
      stacks.some((s) => numberOf(state, s.at(-1)?.cardId ?? -1) === KING),
    );
  if (player.rage < KING_RAGE && reach >= KING_RAGE && king) return false;
  const despairTarget =
    player.hand.some((c) => numberOf(state, c.cardId) === DESPAIR) &&
    Object.values(opponent.zones).some((stacks) =>
      stacks.some((s) => {
        const top = s.at(-1);
        return top !== undefined && isBattle(state.cards[top.cardId]);
      }),
    );
  if (player.rage < DESPAIR_RAGE && reach >= DESPAIR_RAGE && despairTarget)
    return false;
  return true;
}

/**
 * #457 (a tester's record b04f749e move 29): when the opponent will counter the bot this turn
 * whatever it does (their counter power is at least the highest threat the bot can reach, 7.4.3),
 * spending a card on rage buys nothing: the turn should move forward. Rage discards and passing
 * are argued against and invasions are freed. It stays out while a removal card could lower their
 * counter power this turn, and while a rage discard this turn would reach a Wrangler threshold
 * that matters (Monarch, Dec 3): 3 rage with a King on the board or in hand (its Kings in zones 1
 * to 5 can't be destroyed), or 2 rage with Despair in hand and a battle card of theirs to hit.
 * In the Wrangler mirror it steps aside for `wranglerMirrorInvade` (#787) while that is on.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 10,
  switch: "wranglerCounteredAnyway",
  chose:
    "the opponent counters this turn whatever happens, so the turn moves forward instead of spending a card on rage",
  leftOut:
    "the opponent counters this turn whatever happens, so a rage discard here spends a card for nothing",
  apply({ state, actions, me, theirs, against, rescued, options }) {
    if (state.pendingChoice || state.turnPlayer !== me) return;
    // #787: in the Wrangler mirror, `wranglerMirrorInvade` decides the invasions instead.
    if (options?.mirrorInvade !== false && vsWrangler(state, me, theirs))
      return;
    const invasions = actions.filter(
      (a) => a.type === "invade" || a.type === "invadeFromDeck",
    );
    if (invasions.length === 0) return;
    if (!counteredAnyway(state, actions, me)) return;
    for (const a of actions) {
      if (a.type === "gainRage" || a.type === "pass")
        mark(against, a, ID, "against");
    }
    for (const a of invasions) {
      against.delete(a);
      mark(rescued, a, ID, "freed");
    }
  },
});
