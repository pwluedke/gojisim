import type { UndoBoundary } from "@gojisim/engine";

/** How the undo request names each boundary it crosses (#824). */
const NOUN: Record<UndoBoundary, string> = {
  draw: "a draw",
  search: "a search",
  reveal: "a reveal",
  shuffle: "a shuffle",
  random: "a random result",
  opponentAction: "the other player's action",
  gameOver: "the end of the game",
};

/**
 * #824 (Paul, Dec 23): the undo request's line when the undo would take back a draw, search,
 * reveal, shuffle or random result, so the yes is informed; `null` when it crosses none. The game
 * replays from its seed, so a shuffle or random result comes out the same when played again.
 */
export function undoCrossText(crosses: readonly UndoBoundary[]): string | null {
  if (crosses.length === 0) return null;
  const nouns = crosses.map((b) => NOUN[b]);
  const list =
    nouns.length === 1
      ? nouns[0]
      : `${nouns.slice(0, -1).join(", ")} and ${nouns.at(-1)}`;
  const same = crosses.some((b) => b === "random" || b === "shuffle")
    ? " Playing it again gives the same result."
    : "";
  return `This takes back ${list}; you both keep what you saw.${same}`;
}
