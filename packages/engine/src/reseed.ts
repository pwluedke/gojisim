import { normalizeSeed, shuffleInPlace } from "./rng";
import type { GameState } from "./types";

/**
 * A copy of `state` with its hidden order redrawn from `seed`, for games played on from one
 * recorded position (position checks, Paul, Dec 2): each player's main deck is shuffled again
 * (6.3.1.3) and the RNG is reseeded for everything after. The board, hands, discard piles and
 * monster decks (placed in order, 6.3.1.2) stay as they are, so every seed plays the same
 * position into a different future. The original state is untouched.
 */
export function reseedHidden(
  state: GameState,
  seed: number | string,
): GameState {
  const next = JSON.parse(JSON.stringify(state)) as GameState;
  next.rngState = normalizeSeed(seed);
  for (const player of next.players) shuffleInPlace(next, player.deck);
  return next;
}
