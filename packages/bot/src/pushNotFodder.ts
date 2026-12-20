import type { Action, GameState, PlayerId } from "@gojisim/engine";
import { isPushStrategy, winsNow } from "./cardRules";

/**
 * R-91, #733 (`pushNotFodder`, card rule 48, every deck): a push strategy (from the card data,
 * `isPushStrategy`: placed in a strategy zone, it moves the opponent's monster, as Godzilla Landing
 * EBP01-030 or The Slithering Disaster EBP04-078) isn't paid for an invasion while another card can
 * pay, unless that invasion wins now. Its push does more than its invasion icon; the invasion
 * itself stays. Tester report: Level 100 Wrangler paid a turn 7 invasion with Landing where the
 * deep search pays with a spare monster card and keeps the Landing (379ccdd1 --at 20).
 */
export function pushNotFodderDead(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  if (state.pendingChoice || state.turnPlayer !== me) return [];
  const player = state.players.find((p) => p.id === me);
  if (!player) return [];
  const numberOf = (id: string) => {
    const card = player.hand.find((c) => c.instanceId === id);
    return card ? state.cards[card.cardId]?.deckCardNumber : undefined;
  };
  const invades = actions.filter((a) => a.type === "invade");
  const push = invades.filter((a) => {
    if (a.type !== "invade") return false;
    const number = numberOf(a.cardInstanceId);
    return (
      number !== undefined && isPushStrategy(number) && !winsNow(state, a, me)
    );
  });
  // The invasion needs another payer: with only push strategies to pay, it stays.
  return push.length < invades.length ? push : [];
}
