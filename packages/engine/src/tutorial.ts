/**
 * #624 (Paul, Dec 11): the new-player tutorial's scripts. A script is one fixed game, from setup to
 * the player's win: the seed, the player's starter deck and seat, and every decision of the game in
 * order, each with the coach's text, what to highlight and the rule it teaches. The bot's decisions
 * are in the script too, so the game plays out the same way every time.
 *
 * A step names its move by what a player sees (the move's type, the card's number, the zone),
 * never by card instance ids, which change from game to game. `resolveStep` finds the one legal
 * move that matches; copies of the same card count as one. `playScript` plays a whole script and
 * throws at the first step that doesn't resolve, so a card data or rules change that breaks a
 * script fails the engine's test (`test/tutorial.test.ts`).
 *
 * The scripts are data (`packages/cards/data/tutorial/<id>.json`); the tutorial screen (`/play`)
 * reads the same steps for its coach panel.
 */
import { locate } from "./interpreter";
import { applyAction, getLegalActions } from "./actions";
import { advanceToDecision } from "./phases";
import { startGame } from "./record";
import type { PlayerSetup } from "./setup";
import type { Action, FirstPick, GameState, PlayerId } from "./types";

/** What a step's move is, as the player sees it. Unset fields match anything. */
export interface ScriptMove {
  type: Action["type"];
  /** The card played, activated, discarded or chosen: its deck card number. */
  card?: string;
  /** A battle card's zone (`playBattle`). */
  zone?: number;
  /** Played on top of the card in that zone (`playBattle`). */
  onTop?: boolean;
  /** A strategy card's zone (`activateStrategy`). */
  strategyZone?: number;
  /** A choice's option id when it isn't a card: `yes`, `no`, `done`, `<player>:<zone>`. */
  option?: string;
  /**
   * Which of the matching moves, in the engine's order, when copies of the card sit in different
   * places (a deck search with one copy in the deck and one in the discard pile). Default: the first.
   */
  copy?: number;
}

export interface ScriptStep {
  /** Whose decision it is. */
  who: "player" | "bot";
  move: ScriptMove;
  /** The coach panel's text for the player's step; the one-line caption for the bot's. */
  coach: string;
  /** What the coach highlights: a card in hand or on the board, or a zone. */
  highlight?: { card?: string; zone?: number };
  /** The Comprehensive Rules v1.2 number the step teaches, e.g. "8.2.1". */
  rule?: string;
}

export interface TutorialScript {
  id: string;
  title: string;
  seed: string;
  /** The player's starter deck; the bot plays the other one. */
  player: "esd01" | "esd02";
  playerSeat: PlayerId;
  /** Who goes first (6.3.1.4), so setup is the same every time. */
  firstPlayer: PlayerId;
  steps: ScriptStep[];
  /** How the script ends: with the player's win (every tutorial script; a test fixture may stop earlier). */
  ends?: "win";
}

/** The other seat. */
const other = (seat: PlayerId): PlayerId => (seat === "P1" ? "P2" : "P1");

/** The deck card number behind an action's card (a hand or board card, or a choice's option). */
function cardOf(state: GameState, action: Action): string | undefined {
  if (action.type === "choose") {
    const option = state.pendingChoice?.options.find(
      (o) => o.id === action.optionId,
    );
    return option?.cardId === null || option?.cardId === undefined
      ? undefined
      : state.cards[option.cardId]?.deckCardNumber;
  }
  if (!("cardInstanceId" in action)) return undefined;
  const at = locate(state, action.cardInstanceId);
  return at ? state.cards[at.card.cardId]?.deckCardNumber : undefined;
}

/** Whether `action` is the move `move` names. */
export function matchesMove(
  state: GameState,
  action: Action,
  move: ScriptMove,
): boolean {
  if (action.type !== move.type) return false;
  if (move.card !== undefined && cardOf(state, action) !== move.card)
    return false;
  if (
    move.zone !== undefined &&
    (!("zone" in action) || action.zone !== move.zone)
  )
    return false;
  if (
    move.onTop !== undefined &&
    action.type === "playBattle" &&
    (action.onTop === true) !== move.onTop
  )
    return false;
  if (
    move.strategyZone !== undefined &&
    (!("strategyZone" in action) || action.strategyZone !== move.strategyZone)
  )
    return false;
  if (
    move.option !== undefined &&
    (action.type !== "choose" || action.optionId !== move.option)
  )
    return false;
  return true;
}

/** A move's identity apart from which copy of a card it uses. */
function moveKey(state: GameState, action: Action): string {
  const { player: _player, ...rest } = action as Action &
    Record<string, unknown>;
  const fields = { ...rest } as Record<string, unknown>;
  delete fields["cardInstanceId"];
  delete fields["costCardInstanceId"];
  if (action.type === "choose") delete fields["optionId"];
  return JSON.stringify({ ...fields, card: cardOf(state, action) });
}

export class ScriptError extends Error {}

/**
 * The legal move a step names, for the seat whose decision it is. Throws a `ScriptError` when
 * it's not that seat's decision, when no legal move matches, or when the step matches two moves
 * that aren't copies of the same card.
 */
export function resolveStep(
  state: GameState,
  script: Pick<TutorialScript, "playerSeat">,
  step: ScriptStep,
  index: number,
): Action {
  const seat =
    step.who === "player" ? script.playerSeat : other(script.playerSeat);
  const decider = (state.pendingChoice?.player ?? state.turnPlayer) as PlayerId;
  if (state.result)
    throw new ScriptError(`Step ${index + 1}: the game is already over`);
  if (decider !== seat)
    throw new ScriptError(
      `Step ${index + 1}: it's ${decider}'s decision, not the ${step.who}'s (${seat})`,
    );
  const found = getLegalActions(state, seat).filter((a) =>
    matchesMove(state, a, step.move),
  );
  if (found.length === 0)
    throw new ScriptError(
      `Step ${index + 1}: no legal move matches ${JSON.stringify(step.move)}`,
    );
  if (step.move.copy !== undefined) {
    const picked = found[step.move.copy];
    if (!picked)
      throw new ScriptError(
        `Step ${index + 1}: copy ${step.move.copy} of ${found.length} matching moves doesn't exist`,
      );
    return picked;
  }
  const keys = new Set(found.map((a) => moveKey(state, a)));
  if (keys.size > 1)
    throw new ScriptError(
      `Step ${index + 1}: ${keys.size} different legal moves match ${JSON.stringify(step.move)}; name it more exactly`,
    );
  return found[0] as Action;
}

/** The two decks of a script: the player's starter in its seat, the other starter in the bot's. */
export function scriptDecks(
  script: Pick<TutorialScript, "player" | "playerSeat">,
  starters: Record<"esd01" | "esd02", Omit<PlayerSetup, "id">>,
): [PlayerSetup, PlayerSetup] {
  const bot = script.player === "esd01" ? "esd02" : "esd01";
  const deck = (seat: PlayerId) => ({
    id: seat,
    ...(seat === script.playerSeat ? starters[script.player] : starters[bot]),
  });
  return [deck("P1"), deck("P2")];
}

/**
 * The First / Second pick (6.3.1.4) that makes the script's player first: one RNG draw either way,
 * so the pick decides it. A record of the game (a tutorial report's) carries it for replay.
 */
export function scriptFirstPick(
  script: TutorialScript,
  starters: Record<"esd01" | "esd02", Omit<PlayerSetup, "id">>,
): FirstPick {
  const probe = startGame({
    seed: script.seed,
    decks: scriptDecks(script, starters),
    firstPick: { player: "P1", card: 0 },
  });
  return {
    player: "P1",
    card: probe.firstPlayer === script.firstPlayer ? 0 : 1,
  };
}

/** The game a script starts from: its seed, decks and first player (6.3.1.4). */
export function scriptStart(
  script: TutorialScript,
  starters: Record<"esd01" | "esd02", Omit<PlayerSetup, "id">>,
): GameState {
  return startGame({
    seed: script.seed,
    decks: scriptDecks(script, starters),
    firstPick: scriptFirstPick(script, starters),
  });
}

/**
 * Plays a whole script: each step resolved and applied, the game advanced to the next decision.
 * Returns every state (before each step, and the last). Throws a `ScriptError` at the first step
 * that doesn't resolve, or when a script that ends in a win doesn't.
 */
export function playScript(
  script: TutorialScript,
  starters: Record<"esd01" | "esd02", Omit<PlayerSetup, "id">>,
): GameState[] {
  let state = scriptStart(script, starters);
  const states = [state];
  script.steps.forEach((step, i) => {
    const action = resolveStep(state, script, step, i);
    state = advanceToDecision(applyAction(state, action));
    states.push(state);
  });
  if (script.ends === "win" && state.result?.winner !== script.playerSeat)
    throw new ScriptError(
      `The script ends without the player's win (${state.result ? `winner ${state.result.winner}` : "the game goes on"})`,
    );
  return states;
}
