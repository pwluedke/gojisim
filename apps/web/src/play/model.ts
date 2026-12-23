import type { GameState } from "@gojisim/engine";
import type { SeatConfig } from "../game/bots";
import type { PlayerId } from "../game/session";

/**
 * Who sits at the bottom of the board (M5a): the human seat against a bot; with two bots, P1.
 * #664: with two human seats (Goldfish), the player who decides now.
 */
export function bottomPlayer(
  state: GameState,
  seats: Record<PlayerId, SeatConfig>,
): PlayerId {
  const humans = (["P1", "P2"] as const).filter(
    (id) => seats[id].kind === "human",
  );
  if (humans.length === 1) return humans[0] as PlayerId;
  // #664 (Goldfish, one person playing both seats): the board turns to whoever decides now.
  if (humans.length === 2)
    return (state.pendingChoice?.player ?? state.turnPlayer) as PlayerId;
  return "P1";
}

// The board model moved to the engine in M9a, so the head to head server builds the same board.
export {
  type BoardModel,
  boardModel,
  type DiscardNeed,
  discardNeeded,
  discardNeededText,
  MECHA_KING_GHIDORAH,
  MECHA_KING_GHIDORAHS,
  mechaCheckNeeded,
  mechaCheckText,
} from "@gojisim/engine";
