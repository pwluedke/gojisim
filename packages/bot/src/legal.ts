import type { Card } from "@gojisim/cards";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type CardInstance,
  getLegalActions as engineLegalActions,
  type GameState,
  type PlayerId,
  type PlayerView,
} from "@gojisim/engine";

/**
 * Paul's order (Dec 23, 14:24 CST, #819, `noLandingPay`): "don't ever under any circumstance
 * invade with godzilla landing until otherwise instructed". The bot never pays an invasion's cost
 * (8.6.1) with Godzilla Landing EBP01-030, any print: every deck, level and bot. It's a hard
 * filter on the legal actions, ahead of the card rules, the plans, card rules 7 and 36 and the
 * search (root, tree, rollouts and every lookahead read through `getLegalActions` here), so no
 * rule can bring it back. With Landing the only payment, the bot doesn't invade.
 *
 * The one exception (Paul, 14:32 and 14:34): a Landing-paid invasion whose win is guaranteed.
 * That's `winsNow` exactly (the game is over once the engine settles, no decision left for
 * anyone), checked once on the real game state in `botInput`, never on a guess at hidden cards
 * (`landingWinsNow`). Those exact actions are allowed for the decision (`setLandingAllowed`).
 *
 * `invadeFromDeck` (the deck's hidden top card pays, 8.6, E21) isn't a choice of card, so it stays.
 */
export const GODZILLA_LANDING = "EBP01-030";

let landingBan = true;
/**
 * `landingOwnSeat` (Monarch, Dec 24): the bot whose own moves `getLegalActions` filters. Paul's
 * order is about the bot's own invasions; the opponent's moves in the search tree and rollouts
 * keep their Landing-paid invasions, since a human (or another bot) may still pay with Landing.
 * `null`: every player's (the switch off, tests, callers with no seat set). The explicit filters
 * (`withoutLandingPay`, `withoutLandingPayView`) always apply.
 */
let landingBot: PlayerId | null = null;
/** The guaranteed-win Landing invasions allowed for the current decision, by action. */
let allowed = new Set<string>();

const keyOf = (a: Action) => JSON.stringify(a);

/** Allows these guaranteed-win Landing invasions (from `botInput`) for the next decisions. */
export function setLandingAllowed(actions: readonly Action[] = []): void {
  allowed = new Set(actions.map(keyOf));
}

/**
 * Turns the filter on or off for the bot's next decisions (`noLandingPay`; on by default). With
 * `bot` (`landingOwnSeat`), the search's lists filter only that player's moves.
 */
export function setLandingBan(on: boolean, bot: PlayerId | null = null): void {
  landingBan = on;
  landingBot = bot;
}

/** Whether the filter is on. */
export function landingBanOn(): boolean {
  return landingBan;
}

/** Whether `action` is an invasion paid with Godzilla Landing (by base card number, every print). */
export function paysWithLanding(
  cards: Readonly<Record<string, Card>>,
  hand: readonly CardInstance[],
  action: Action,
): boolean {
  if (action.type !== "invade") return false;
  const card = hand.find((c) => c.instanceId === action.cardInstanceId);
  return !!card && cards[card.cardId]?.baseCardNumber === GODZILLA_LANDING;
}

/** Whether `action` wins the game now, played out on the full state (no decision left). */
function winsNow(state: GameState, action: Action): boolean {
  try {
    return (
      advanceToDecision(applyAction(state, action)).result?.winner ===
      action.player
    );
  } catch {
    return false;
  }
}

/**
 * The Landing-paid invasions among `actions` whose win is guaranteed, on the real game state
 * `state` (call it only with the real state, never a determinization).
 */
export function landingWinsNow(
  state: GameState,
  actions: readonly Action[],
): Action[] {
  return actions.filter((a) => {
    const hand = state.players.find((p) => p.id === a.player)?.hand ?? [];
    return paysWithLanding(state.cards, hand, a) && winsNow(state, a);
  });
}

/** `actions` without the Landing-paid invasions (but the allowed wins), when the filter is on. */
export function withoutLandingPay(
  state: GameState,
  actions: readonly Action[],
  on = landingBan,
  /** The allowed wins; the current decision's (`setLandingAllowed`) when not given. */
  wins?: readonly Action[],
): Action[] {
  if (!on) return [...actions];
  const ok = wins ? new Set(wins.map(keyOf)) : allowed;
  return actions.filter((a) => {
    const hand = state.players.find((p) => p.id === a.player)?.hand ?? [];
    return !paysWithLanding(state.cards, hand, a) || ok.has(keyOf(a));
  });
}

/** As `withoutLandingPay`, from a player's own view (the root list and the baseline bots). */
export function withoutLandingPayView(
  view: PlayerView,
  actions: readonly Action[],
  on = landingBan,
  wins: readonly Action[] = [],
): Action[] {
  if (!on) return [...actions];
  const ok = new Set(wins.map(keyOf));
  return actions.filter((a) => {
    const hand = view.players.find((p) => p.id === a.player)?.hand.cards ?? [];
    return !paysWithLanding(view.cards, hand, a) || ok.has(keyOf(a));
  });
}

/** The engine's legal actions without the Landing-paid invasions (the bot's only move list). */
export function getLegalActions(state: GameState, player: PlayerId): Action[] {
  // `landingOwnSeat`: the opponent's moves in the search keep their Landing-paid invasions.
  if (landingBot !== null && player !== landingBot)
    return engineLegalActions(state, player);
  return withoutLandingPay(state, engineLegalActions(state, player));
}
