import {
  type Action,
  advanceToDecision,
  applyAction,
  type GameState,
  type PlayerId,
} from "@gojisim/engine";
import { losesWithoutStrategy } from "./cardRules";

/** Strategy cards in play that cover the monster: one the opponent can destroy, and one more. */
const COVER = 2;

/**
 * Card rule 49 (#753, R-95, a tester's record 98798caa move 79): Godzilla (1995) EBP03-013 loses
 * you the game at the start of the counter phase in the opponent's turn while your strategy zones
 * are empty. Card rule 1 lets it be played when a strategy card can still follow this turn, but
 * other rules (play rule 4, card rule 5) then held that strategy card back, and the bot passed.
 *
 * One card isn't enough cover: at that spot the opponent's next monster (Godzilla Ultima
 * EBP04-025) destroyed it, and the bot lost all the same; with two it won. So with such a monster
 * as `me`'s invading monster and fewer than `COVER` strategy cards in play, the strategy cards that
 * would stay there are freed from every other rule (`plays`), and ending the turn is ruled out
 * (`passes`). Null when it's covered, or there's no card to cover it with.
 */
export function strategyNeeded(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): { plays: Action[]; passes: Action[] } | null {
  if (state.pendingChoice || state.turnPlayer !== me) return null;
  const player = state.players.find((p) => p.id === me);
  const top = player?.invadingMonsterZone.at(-1);
  const card = top ? state.cards[top.cardId] : undefined;
  if (!player || !card || !losesWithoutStrategy(card.deckCardNumber))
    return null;
  const now = inPlay(state, me);
  if (now >= COVER) return null;
  const plays = actions.filter(
    (a) => a.type === "activateStrategy" && staysInPlay(state, a, me, now),
  );
  if (plays.length === 0) return null;
  return { plays, passes: actions.filter((a) => a.type === "pass") };
}

/** How many of `me`'s strategy zones hold a card. */
const inPlay = (state: GameState, me: PlayerId) =>
  state.players
    .find((p) => p.id === me)
    ?.strategyZones.filter((zone) => zone.length > 0).length ?? 0;

/** Whether playing `action` leaves `me` with more strategy cards in play than `now`. */
function staysInPlay(
  state: GameState,
  action: Action,
  me: PlayerId,
  now: number,
): boolean {
  try {
    return inPlay(advanceToDecision(applyAction(state, action)), me) > now;
  } catch {
    return false;
  }
}
