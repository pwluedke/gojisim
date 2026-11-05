import { getCardAbilities } from "@gojisim/cards";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type CardInstance,
  counterPowerOf,
  type GameState,
  getLegalActions,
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
 * #130: in an Evolution search (12.6.2) that may be declined, picking a copy of the evolving card
 * itself is dead: it swaps a card for the same card (Battra (Larva) into Battra (Larva)).
 * #131: playing a card now is dead when one of its own abilities that doesn't apply now would
 * apply if it were played after the invade still open this turn (Super-X ESD02-009's rage loss needs your monster in zone 4
 * or beyond: invade first). Read from the engine's log, not a card list.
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

/** #130: an Evolution search's pick of a copy of the evolving card, while declining is open. */
function evolvesIntoCopy(state: GameState, action: Action, player: PlayerId) {
  const choice = state.pendingChoice;
  if (action.type !== "choose" || choice?.player !== player) return false;
  if (choice.rule !== "12.6.2" || !choice.options.some((o) => o.id === "done"))
    return false;
  const option = choice.options.find((o) => o.id === action.optionId);
  const source = option?.abilityId?.split("#")[0];
  const card = option?.cardId == null ? undefined : state.cards[option.cardId];
  return (
    !!source &&
    option?.abilityId?.endsWith("#evolution") === true &&
    card?.deckCardNumber === source
  );
}

/**
 * The card's own abilities that triggered and applied in the log entries after `from`: those
 * that went into standby (10.6.2), less any whose condition then failed. An ability gated off
 * (an awakening not reached) never triggers, so it logs nothing.
 */
const appliedOwn = (state: GameState, from: number, cardNumber: string) => {
  const own = (e: { payload: Record<string, unknown> }) =>
    String(e.payload["abilityId"] ?? "").startsWith(`${cardNumber}#`);
  const entries = state.log.slice(from);
  const failed = new Set(
    entries
      .filter((e) => e.type === "conditionNotMet" && own(e))
      .map((e) => String(e.payload["abilityId"])),
  );
  return new Set(
    entries
      .filter((e) => e.type === "enterStandby" && own(e))
      .map((e) => String(e.payload["abilityId"]))
      .filter((id) => !failed.has(id)),
  );
};

/** #131: the play's [enter] ability fails now, and works after an invade still open this turn. */
function betterAfterInvade(
  state: GameState,
  action: Action,
  player: PlayerId,
): boolean {
  if (action.type !== "playBattle" && action.type !== "activateStrategy")
    return false;
  if (state.turnFlags.invasionUsed || state.pendingChoice) return false;
  const me = state.players.find((p) => p.id === player);
  const played = me?.hand.find((c) => c.instanceId === action.cardInstanceId);
  const number = played
    ? state.cards[played.cardId]?.deckCardNumber
    : undefined;
  if (!number) return false;
  const now = advanceToDecision(applyAction(state, action));
  const appliedNow = appliedOwn(now, state.log.length, number);
  const invades = getLegalActions(state, player).filter(
    (a) => a.type === "invade" && a.cardInstanceId !== action.cardInstanceId,
  );
  for (const invade of invades) {
    const after = advanceToDecision(applyAction(state, invade));
    if (after.result !== null || after.pendingChoice) continue;
    if (after.turnPlayer !== player) continue;
    const again = getLegalActions(after, player).find(
      (a) =>
        a.type === action.type &&
        a.cardInstanceId === action.cardInstanceId &&
        (a.type !== "playBattle" ||
          (action.type === "playBattle" && a.zone === action.zone)),
    );
    if (!again) continue;
    const later = advanceToDecision(applyAction(after, again));
    const appliedLater = appliedOwn(later, after.log.length, number);
    if ([...appliedLater].some((id) => !appliedNow.has(id))) return true;
  }
  return false;
}

export function isDeadAction(
  state: GameState,
  action: Action,
  player: PlayerId,
): boolean {
  if (evolvesIntoCopy(state, action, player)) return true;
  if (betterAfterInvade(state, action, player)) return true;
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
