import {
  type Action,
  counterPowerOf,
  type GameState,
  getLegalActions,
  getThreat,
  type PlayerId,
} from "@gojisim/engine";
import { counterPlays, winsNow } from "../cardRules";
import { playOut } from "../mxPlan";
import { defineRule } from "./defineRule";
import {
  battleCardsInReach,
  battleCardsInZones,
  battleCountMode,
} from "./enablersFirst";

export const ID = "card rule 57";

/** The counter is made, or a way to it is open this turn, on the engine (7.4.3: a tie makes it). */
function counterReachable(state: GameState, me: PlayerId): boolean {
  if (state.result || state.turnPlayer !== me || state.pendingChoice)
    return false;
  const me_ = state.players.find((p) => p.id === me);
  const them = state.players.find((p) => p.id !== me);
  if (!me_ || !them) return false;
  if (counterPowerOf(state, me_) >= getThreat(state, them.id)) return true;
  return counterPlays(state, getLegalActions(state, me), me, true).size > 0;
}

/** Played out, the action destroys a battle card of theirs by an ability (not 11.3's crush). */
function destroysTheirs(
  state: GameState,
  action: Action,
  me: PlayerId,
): GameState | null {
  const after = playOut(state, action);
  if (!after || (after.result && after.result.winner !== me)) return null;
  const seen = state.log.at(-1)?.seq ?? -1;
  const hit = after.log.some(
    (e) =>
      e.seq > seen &&
      e.type === "destroy" &&
      e.player !== me &&
      e.payload["rule"] !== "11.3",
  );
  return hit ? after : null;
}

/**
 * The strategy cards (by card) whose destroy leaves the counter reachable. A card card rule 51
 * holds for its stronger mode (its battle cards go down first, #767) isn't one.
 */
function removals(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  /** Only these cards (by number): the move step's, open before the invasion. */
  only?: ReadonlySet<string>,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  if (!player) return [];
  const verdict = new Map<string, boolean>();
  const have = battleCardsInZones(state, me);
  let reach: number | null = null;
  const heldBy51 = (card: (typeof player.hand)[number]) => {
    const need = battleCountMode(state, card);
    if (need === null || have >= need) return false;
    reach ??= battleCardsInReach(state, actions, me);
    return have + reach >= need;
  };
  return actions.filter((a) => {
    if (a.type !== "activateStrategy") return false;
    const card = player.hand.find((c) => c.instanceId === a.cardInstanceId);
    if (card && heldBy51(card)) return false;
    const key = card ? state.cards[card.cardId]?.deckCardNumber : undefined;
    if (only && (key === undefined || !only.has(key))) return false;
    if (key !== undefined && verdict.has(key)) return verdict.get(key)!;
    const after = destroysTheirs(state, a, me);
    const ok = after !== null && counterReachable(after, me);
    if (key !== undefined) verdict.set(key, ok);
    return ok;
  });
}

/** The strategy cards in hand (by number) card rule 51 doesn't hold now. */
function openStrategies(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Set<string> {
  const player = state.players.find((p) => p.id === me);
  const open = new Set<string>();
  if (!player) return open;
  const have = battleCardsInZones(state, me);
  const reach = battleCardsInReach(state, actions, me);
  for (const a of actions) {
    if (a.type !== "activateStrategy") continue;
    const card = player.hand.find((c) => c.instanceId === a.cardInstanceId);
    if (!card) continue;
    const need = battleCountMode(state, card);
    if (need !== null && have < need && have + reach >= need) continue;
    const key = state.cards[card.cardId]?.deckCardNumber;
    if (key !== undefined) open.add(key);
  }
  return open;
}

/**
 * Card rule 57 (#850, R-130, Ian's Wrangler mirror, game 78d2a579 turn 13): remove, move, remove.
 * Card rule 7 takes a way to the counter and removes every other move, so a Godzilla's Bite EPR-005
 * (destroy their battle cards in your monster's column, 4.4.5.4) waited and the bot made the counter
 * with one King of the Monsters still out. Ian's line: Bite the King in his zone 1 (the column of
 * the bot's zone 5), invade to zone 7 (its column holds his zone 2), Bite the other King, and still
 * make the counter (15,000 against 15,000, 7.4.3).
 *
 * While a way to the counter is open, a strategy card that destroys a battle card of theirs goes
 * first when, played out on the engine, the counter is still reachable after it. With none, an
 * invasion goes first when after it such a destroy is there and the counter is still reachable after
 * both. Every other move waits (an invasion that wins now stays), and rule 7 stands down. A strategy
 * card card rule 51 holds for its stronger mode (#767) is left to it.
 */
export default defineRule({
  id: ID,
  where: "cardRulesDead",
  order: 57,
  switch: "removeMoveRemove",
  outranksRule7: true,
  chose:
    "it destroys their battle card first, or moves to line one up, and the counter is still made this turn",
  leftOut:
    "a strategy card can destroy their battle card first (or an invasion can line one up), and the counter is still made this turn, so that goes first",
  apply({ state, actions, me }) {
    if (state.pendingChoice || state.turnPlayer !== me || state.result)
      return [];
    if (!actions.some((a) => a.type === "activateStrategy")) return [];
    if (!counterReachable(state, me)) return [];
    let keep = removals(state, actions, me);
    // The move step: the strategy cards open now (card rule 51 not holding them; an invasion's
    // cost can shrink the hand so it lets go after).
    const open = openStrategies(state, actions, me);
    if (keep.length === 0 && open.size > 0)
      keep = actions.filter((a) => {
        if (a.type !== "invade") return false;
        const after = playOut(state, a);
        if (!after || after.result || after.turnPlayer !== me) return false;
        return removals(after, getLegalActions(after, me), me).length > 0;
      });
    if (keep.length === 0) return [];
    const kept = new Set(keep);
    return actions.filter((a) => !kept.has(a) && !winsNow(state, a, me));
  },
});
