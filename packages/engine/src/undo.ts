import { type GameRecord, replay } from "./record";
import { nextRandom } from "./rng";
import type { Action, GameState, PlayerId } from "./types";

/**
 * Why an action can't be taken back (M5e Casual undo). Undo never crosses one of these: a draw,
 * a reveal, a shuffle, any random result, an action by the opponent, or the end of the game, nor
 * the opening of a search pick (the searcher looks into the deck). #445 (Paul, Nov 30): a search
 * that found nothing (5.8.1.2), and that search's own shuffle of the searcher's deck, give nothing
 * away, so Undo may cross them. #772 (R-103, Paul, Dec 22): a search that found a card too, with
 * its own reveal of the cards it found (5.10.1) and its own shuffle: the pick came from a pool the
 * player had already seen, and the search window never shows the deck's order (decision 165), so
 * a misclicked pick can be taken back and made again.
 */
export type UndoBoundary =
  | "opponentAction"
  | "draw"
  | "search"
  | "reveal"
  | "shuffle"
  | "random"
  | "gameOver";

/**
 * The boundaries that only make new information known (#824, Paul, Dec 23): online Casual undo
 * may cross them on the other player's yes, and both players keep what they saw. An action by the
 * opponent and the end of the game stay boundaries everywhere.
 */
export const KNOWLEDGE_BOUNDARIES: ReadonlySet<UndoBoundary> = new Set([
  "draw",
  "search",
  "reveal",
  "shuffle",
  "random",
]);

/** Log entries that make new information known, by the boundary they are. */
const BOUNDARY_LOGS: Record<string, UndoBoundary> = {
  draw: "draw",
  reshuffle: "draw",
  search: "search",
  reveal: "reveal",
  shuffleDeck: "shuffle",
  // Cards sent from the top of a deck to the discard pile become known (E2, EBP03-004).
  mill: "reveal",
};

/** Whether the pending choice shows `player` cards from a deck or monster deck (a search pick). */
function looksIntoDeck(state: GameState): boolean {
  const choice = state.pendingChoice;
  if (!choice) return false;
  const inDecks = new Set(
    state.players.flatMap((p) =>
      [...p.deck, ...p.monsterDeck].map((c) => c.instanceId),
    ),
  );
  return choice.options.some((o) => inDecks.has(o.id));
}

/**
 * The boundary `action` crossed on its way from `before` to `after` (the next decision), or
 * `null` when `player` may take it back. Only `player`'s own actions can be undone.
 */
export function undoBoundary(
  before: GameState,
  after: GameState,
  action: Action,
  player: PlayerId,
): UndoBoundary | null {
  if (action.player !== player) return "opponentAction";
  if (after.result !== null) return "gameOver";
  // #445, #772: the player's own searches, by searcher and ability, until their own shuffle.
  const searches: string[] = [];
  // #772: how many of each search's found cards its own reveal may still show.
  const reveals = new Map<string, number>();
  // The random steps those shuffles took: a shuffle of n cards draws n - 1 numbers (Fisher-Yates).
  let steps = 0;
  for (const entry of after.log.slice(before.log.length)) {
    const key = `${entry.player ?? ""}|${String(entry.payload?.["abilityId"] ?? "")}`;
    if (entry.type === "search" && entry.player === player) {
      searches.push(key);
      const found = Number(entry.payload?.["found"] ?? 0);
      if (found > 0) reveals.set(key, (reveals.get(key) ?? 0) + found);
      continue;
    }
    if (entry.type === "reveal" && (reveals.get(key) ?? 0) > 0) {
      reveals.set(key, (reveals.get(key) ?? 0) - 1);
      continue;
    }
    if (entry.type === "shuffleDeck" && searches.includes(key)) {
      searches.splice(searches.indexOf(key), 1);
      const deck = after.players.find((p) => p.id === entry.player)?.deck;
      steps += Math.max(0, (deck?.length ?? 0) - 1);
      continue;
    }
    const boundary = BOUNDARY_LOGS[entry.type];
    if (boundary) return boundary;
  }
  // A search pick is open: the searcher has looked at the deck, before the `search` log entry.
  if (looksIntoDeck(after)) return "search";
  if (after.revealed.some((id) => !before.revealed.includes(id)))
    return "reveal";
  // Every random number drawn must be one of those shuffles'; anything else is a random result.
  let rng = before.rngState;
  for (let i = 0; i < steps; i++) rng = nextRandom(rng).state;
  if (after.rngState !== rng) return "random";
  return null;
}

/**
 * Whether `player` may undo the record's last action (M5e): it is theirs and crossed no
 * boundary. `states[i]` is the state after `i` actions, as in `replayAll`.
 */
export function canUndo(
  record: GameRecord,
  states: readonly GameState[],
  player: PlayerId,
): boolean {
  const n = record.actions.length;
  if (n === 0 || states.length !== n + 1) return false;
  return (
    undoBoundary(
      states[n - 1] as GameState,
      states[n] as GameState,
      record.actions[n - 1] as Action,
      player,
    ) === null
  );
}

/**
 * Takes back the last action by replaying the record without it (M5e). The undo is not a game
 * action: the returned record simply ends one action earlier.
 */
export function undoLast(record: GameRecord): {
  record: GameRecord;
  state: GameState;
} {
  if (record.actions.length === 0) throw new Error("Nothing to undo");
  const shorter = { ...record, actions: record.actions.slice(0, -1) };
  return { record: shorter, state: replay(shorter) };
}
