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
 * The one exception (Paul, 14:32): "if landing can be used to invade for the win, that should be
 * the exception": a Landing-paid invasion that wins the game now (5.13.1.1.2) stays.
 *
 * `invadeFromDeck` (the deck's hidden top card pays, 8.6, E21) isn't a choice of card, so it stays.
 */
export const GODZILLA_LANDING = "EBP01-030";

let landingBan = true;

/** Turns the filter on or off for the bot's next decisions (`noLandingPay`; on by default). */
export function setLandingBan(on: boolean): void {
  landingBan = on;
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

/** Whether `action` wins the game now, played out on the full state. */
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
 * `actions` without the Landing-paid invasions (from the full state), when the filter is on; one
 * that wins the game now stays (Paul's exception).
 */
export function withoutLandingPay(
  state: GameState,
  actions: readonly Action[],
  on = landingBan,
): Action[] {
  if (!on) return [...actions];
  return actions.filter((a) => {
    const hand = state.players.find((p) => p.id === a.player)?.hand ?? [];
    return !paysWithLanding(state.cards, hand, a) || winsNow(state, a);
  });
}

/**
 * As `withoutLandingPay`, from a player's own view (the root list and the baseline bots read only
 * that). The win exception reads the public win condition there: the invader's monster in zone 8
 * and no battle card in their zone 8 (5.13.1.1.2).
 */
export function withoutLandingPayView(
  view: PlayerView,
  actions: readonly Action[],
  on = landingBan,
): Action[] {
  if (!on) return [...actions];
  return actions.filter((a) => {
    const mine = view.players.find((p) => p.id === a.player);
    const theirs = view.players.find((p) => p.id !== a.player);
    if (!paysWithLanding(view.cards, mine?.hand.cards ?? [], a)) return true;
    return mine?.monsterPosition === 8 && (theirs?.zones[8].count ?? 1) === 0;
  });
}

/** The engine's legal actions without the Landing-paid invasions (the bot's only move list). */
export function getLegalActions(state: GameState, player: PlayerId): Action[] {
  return withoutLandingPay(state, engineLegalActions(state, player));
}
