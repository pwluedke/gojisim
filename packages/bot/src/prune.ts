import { getCardAbilities } from "@gojisim/cards";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type CardInstance,
  counterPowerOf,
  type GameState,
  getThreat,
  hasFlag,
  type PlayerId,
  type PlayerState,
  ZONE_NUMBERS,
} from "@gojisim/engine";

/**
 * Dead-card pruning (M13a): a strategy activation whose only effect is moving the card out of the
 * hand. Judged from the engine's result on a determinization, not from card names:
 * - the activation logs nothing but the card's placement and its abilities failing
 *   (`conditionNotMet`, `abilityInactive`), and opens no choice; and
 * - any counter power or threat it changes leaves the counter's result as it was, with the
 *   counter already made (7.4.3).
 * The card must have nothing that could matter later: only abilities that resolve on placement
 * and total counter power bonuses. Strategy cards leave at their owner's next start phase (7.2.3),
 * so such a card does nothing past this turn. Battle cards always add counter power and can block,
 * so they are never dead.
 * #194: a protection-only strategy (its continuous abilities only make your cards impossible for
 * the opponent to destroy, beside play rules like a cheaper cost) is dead while activating it
 * protects none of your cards in play, as Godzilla and its son on Monster Island (EBP01-080)
 * with no rank 5 or lower battle card in zones 1-5. The engine's flags decide, not a card list.
 */

/** Log entries an activation makes on its own, with no effect on the game. */
const QUIET_LOGS = new Set([
  "play",
  "place",
  "enterStandby",
  "checkTiming",
  "resolveAbility",
  "conditionNotMet",
  "abilityInactive",
]);

/** Whether a card's abilities can only matter when it is placed, or through total counter power. */
function placementOnly(cardNumber: string): boolean {
  const { abilities } = getCardAbilities(cardNumber);
  return abilities.every(
    (a) =>
      (a.kind === "triggered" && a.trigger.on === "placedInStrategyZone") ||
      (a.kind === "continuous" &&
        a.modifiers.every(
          (m) => "stat" in m && m.stat === "totalCounterPower",
        )),
  );
}

/** Whether `player`'s counter succeeds now (7.4.3: total counter power at least the threat). */
const counters = (state: GameState, player: PlayerId): boolean => {
  const me = state.players.find((p) => p.id === player);
  const opponent = state.players.find((p) => p.id !== player);
  return (
    !!me &&
    !!opponent &&
    counterPowerOf(state, me) >= getThreat(state, opponent.id)
  );
};

/** #194: a card whose continuous abilities only protect your cards from the opponent's destroys. */
function protectionOnly(cardNumber: string): boolean {
  const { abilities } = getCardAbilities(cardNumber);
  const continuous = abilities.filter((a) => a.kind === "continuous");
  return (
    continuous.length > 0 &&
    abilities.every((a) => a.kind === "continuous" || a.kind === "playRule") &&
    continuous.every(
      (a) =>
        a.kind === "continuous" &&
        a.modifiers.every(
          (m) => "flag" in m && m.flag === "cannotBeDestroyedByOpponent",
        ),
    )
  );
}

/** Your cards in play: zones and strategy zones (not the hand or decks). */
const inPlay = (player: PlayerState): CardInstance[] => [
  ...ZONE_NUMBERS.flatMap((z) => player.zones[z].flat()),
  ...player.strategyZones.flat().map((p) => p.card),
];

/** #194: activating it leaves every card of yours in play exactly as protected as before. */
function protectsNothing(
  state: GameState,
  action: Extract<Action, { type: "activateStrategy" }>,
  player: PlayerId,
): boolean {
  const after = advanceToDecision(applyAction(state, action));
  if (after.result !== null) return false;
  if (after.pendingChoice && after.pendingChoice.player === player)
    return false;
  const me = after.players.find((p) => p.id === player);
  if (!me) return false;
  const before = new Set(
    inPlay(state.players.find((p) => p.id === player) ?? me)
      .filter((c) => hasFlag(state, c, "cannotBeDestroyedByOpponent"))
      .map((c) => c.instanceId),
  );
  return inPlay(me).every(
    (c) =>
      c.instanceId === action.cardInstanceId ||
      before.has(c.instanceId) ||
      !hasFlag(after, c, "cannotBeDestroyedByOpponent"),
  );
}

export function isDeadAction(
  state: GameState,
  action: Action,
  player: PlayerId,
): boolean {
  if (action.type !== "activateStrategy") return false;
  const me = state.players.find((p) => p.id === player);
  const opponent = state.players.find((p) => p.id !== player);
  const card = me?.hand.find((c) => c.instanceId === action.cardInstanceId);
  const data = card ? state.cards[card.cardId] : undefined;
  if (!me || !opponent || !data) return false;
  if (protectionOnly(data.deckCardNumber))
    return protectsNothing(state, action, player);
  if (!placementOnly(data.deckCardNumber)) return false;
  const after = advanceToDecision(applyAction(state, action));
  if (after.result !== null) return false;
  if (after.pendingChoice && after.pendingChoice.player === player)
    return false;
  const logs = after.log.slice(state.log.length);
  if (logs.some((e) => !QUIET_LOGS.has(e.type))) return false;
  const meAfter = after.players.find((p) => p.id === player);
  const changed =
    counterPowerOf(after, meAfter ?? me) !== counterPowerOf(state, me) ||
    getThreat(after, opponent.id) !== getThreat(state, opponent.id);
  if (!changed) return true;
  // A bonus that can't change the result: the counter is made without it, and with it.
  return counters(state, player) && counters(after, player);
}

/**
 * The keys of `actions` that are dead in `state`, as long as another action is left: pass and
 * keeping cards always stay available.
 */
export function deadKeys(
  state: GameState,
  actions: readonly Action[],
  player: PlayerId,
  keyOf: (action: Action) => string,
): Set<string> {
  const dead = new Set<string>();
  for (const action of actions)
    if (isDeadAction(state, action, player)) dead.add(keyOf(action));
  const alive = actions.filter((a) => !dead.has(keyOf(a)));
  return alive.length > 0 ? dead : new Set();
}

/** What an invasion paid with no invasion icon logs when it does nothing but discard (1.3.2.2). */
const ZERO_INVADE_LOGS = new Set([
  ...QUIET_LOGS,
  "discard",
  "invade",
  "invasionDone",
]);

/**
 * `zeroInvade` (Monarch, Dec 17): the keys of invasions paid with a card that has no invasion
 * icon and that do nothing but discard it: the monster advances 0 zones (1.3.2.2), nothing
 * triggers, and no choice opens. Empty when that would leave only conceding.
 */
export function zeroInvadeKeys(
  state: GameState,
  actions: readonly Action[],
  player: PlayerId,
  keyOf: (action: Action) => string,
): Set<string> {
  const zero = new Set<string>();
  const me = state.players.find((p) => p.id === player);
  for (const action of actions) {
    if (action.type !== "invade") continue;
    const card = me?.hand.find((c) => c.instanceId === action.cardInstanceId);
    const data = card ? state.cards[card.cardId] : undefined;
    if (!data || (data.invadeZones ?? 0) > 0) continue;
    const after = advanceToDecision(applyAction(state, action));
    if (after.result !== null) continue;
    if (after.pendingChoice && after.pendingChoice.player === player) continue;
    const logs = after.log.slice(state.log.length);
    if (logs.some((e) => !ZERO_INVADE_LOGS.has(e.type))) continue;
    zero.add(keyOf(action));
  }
  const left = actions.filter(
    (a) => a.type !== "concede" && !zero.has(keyOf(a)),
  );
  return left.length > 0 ? zero : new Set();
}

/**
 * `mergeStrategyZones` (Set 5 play check, Dec 18): the keys of a strategy card's activations into
 * any empty strategy zone but the lowest-numbered one. The engine offers only empty zones, and no
 * ability or rule depends on which one a strategy card is in, so the moves are the same; kept
 * apart they split the card's share of the search.
 */
export function strategyZoneDuplicateKeys(
  actions: readonly Action[],
  keyOf: (action: Action) => string,
): Set<string> {
  const lowest = new Map<string, number>();
  for (const action of actions)
    if (action.type === "activateStrategy")
      lowest.set(
        action.cardInstanceId,
        Math.min(
          lowest.get(action.cardInstanceId) ?? Infinity,
          action.strategyZone,
        ),
      );
  const duplicates = new Set<string>();
  for (const action of actions)
    if (
      action.type === "activateStrategy" &&
      action.strategyZone !== lowest.get(action.cardInstanceId)
    )
      duplicates.add(keyOf(action));
  return duplicates;
}
