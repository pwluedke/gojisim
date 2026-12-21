import {
  type Action,
  advanceToDecision,
  applyAction,
  type GameState,
  type PlayerId,
} from "@gojisim/engine";
import { losesWithoutStrategy } from "./cardRules";

/**
 * Card rule 49 (#753, R-95, a tester's record 98798caa move 79): Godzilla (1995) EBP03-013 loses
 * you the game at the start of the counter phase in the opponent's turn while your strategy zones
 * are empty. Card rule 1 lets it be played when a strategy card can still follow this turn, but
 * other rules (play rule 4, card rule 5) then held that strategy card back, and the bot passed.
 *
 * With such a monster as `me`'s invading monster and nothing in its strategy zones, the strategy
 * cards that would stay there are freed from every other rule (`plays`), and ending the turn is
 * ruled out (`passes`). Null when there's nothing to cover, or no card to cover it with.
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
  if (player.strategyZones.some((zone) => zone.length > 0)) return null;
  const plays = actions.filter(
    (a) => a.type === "activateStrategy" && stays(state, a, me),
  );
  if (plays.length === 0) return null;
  return { plays, passes: actions.filter((a) => a.type === "pass") };
}

/** Whether a strategy card is in one of `me`'s strategy zones once `action` is played. */
function stays(state: GameState, action: Action, me: PlayerId): boolean {
  try {
    const after = advanceToDecision(applyAction(state, action));
    return (
      after.players
        .find((p) => p.id === me)
        ?.strategyZones.some((zone) => zone.length > 0) ?? false
    );
  } catch {
    return false;
  }
}
