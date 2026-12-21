import { applyAction } from "./actions";
import { advanceToDecision } from "./phases";
import { createGame, type PlayerSetup } from "./setup";
import { failedRules, validateDeck } from "@gojisim/cards";
import type { Action, FirstPick, GameState, PlayerId } from "./types";

/**
 * Everything needed to rebuild a game: the seed, both decks and every action taken. The engine is
 * deterministic, so replaying the record reproduces the game exactly.
 */
export interface GameRecord {
  version: 1;
  seed: number | string;
  decks: [PlayerSetup, PlayerSetup];
  actions: Action[];
  /**
   * Each deck's legality when the game started. Illegal decks are allowed in every mode with a
   * warning (Paul's ruling, Oct 21, 2026), so replays and stats can mark such games. Optional
   * so records made before it existed still load; replay ignores it.
   */
  deckLegality?: DeckLegality[];
  /**
   * Who sat in each seat (M6d): a human, or a bot with its settings. Replays use the recorded
   * actions and never re-run a bot, so this is information only.
   */
  seats?: Record<PlayerId, SeatRecord>;
  /** The seed the bots' random choices came from (M6d). */
  botSeed?: string;
  /**
   * Players who confirm every target pick (M5d, `GameState.confirmSingleTarget`). It changes
   * which choices are asked, so replay needs it; older records have none.
   */
  confirmSingleTarget?: PlayerId[];
  /** Players who confirm every single-option choice (M5e, `GameState.confirmSingleOption`). */
  confirmSingleOption?: PlayerId[];
  /**
   * Players who choose the order an "evolve all" evolves in (`GameState.chooseEvolveOrder`).
   * Replay needs it; records made before Dec 20, 2026 have none and evolve in zone order.
   */
  chooseEvolveOrder?: PlayerId[];
  /** The First / Second pick (M5e); replay needs it. Without it, 6.3.1.4 picks at random. */
  firstPick?: FirstPick;
  /**
   * Casual or Tournament (M5e). Casual allows undo in `/play`; an undo removes actions from the
   * record, so the record keeps the final line only. Information only for the engine.
   */
  mode?: MatchMode;
  /**
   * The human saw the bot's hand (M5h #13; from M13b it can be turned on mid-game). Set for the
   * whole game once turned on, even if turned off again. Information only: such games never count
   * toward win/loss statistics (M11).
   */
  showOpponentHand?: boolean;
  /** The action index at which `showOpponentHand` was first turned on (M13b; 0 = at the start). */
  showOpponentHandAt?: number;
  /** Achievement progress (later) doesn't count for this game (M13b, set with `showOpponentHand`). */
  excludedFromAchievements?: boolean;
  /**
   * This game's id, a UUID made when it starts, so every upload of the same game replaces one
   * stored file. Information only: replay ignores it; undo and reloading keep it.
   */
  gameId?: string;
  /**
   * The human held Cmd / Ctrl during the First / Second pick and saw which card was First (a
   * Casual peek). Information only, like `showOpponentHand`: such games never count toward
   * win/loss statistics (M11).
   */
  firstPickPeeked?: boolean;
  /**
   * Casual undos (M5h #10), oldest first: what was taken back, by whom and when. Information
   * only: replay never reads it (the taken-back actions are gone from `actions`).
   */
  undos?: UndoEntry[];
  /** How many times each player undid in this game (M5h #10; "takesies-backsies" in M11). */
  undoCount?: Partial<Record<PlayerId, number>>;
  /**
   * Each deck's name as picked on the new-game screen (M5h #18, the fight-card header).
   * Information only; a record without it shows "Mystery Deck".
   */
  deckNames?: Partial<Record<PlayerId, string>>;
  /** Bad Bot! reports (M13b), oldest first. Information only: replay never reads them. */
  botFeedback?: FeedbackEntry[];
  /** Report bug notes (M13b), oldest first. Information only, like `botFeedback`. */
  bugReports?: BugReport[];
  /**
   * #624: a tutorial game, stored only for a report from it: the script's id and the step the
   * player was on. Kept out of My games and stats; its reports go to Paul. Information only.
   */
  tutorial?: { script: string; step: number };
  /** Monster Island Mailbox suggestions (#107), oldest first. Information only. */
  ideas?: IdeaEntry[];
  /**
   * #95: the first error from the app's own code in this game, uploaded at once (at most one per
   * game). Information only.
   */
  crash?: CrashEntry;
  /**
   * #92: uploaded by the post-deploy smoke check, not a tester. `pnpm feedback`, the win rates
   * and the Discord #reports posts leave such games out. Information only.
   */
  smokeCheck?: boolean;
  /**
   * #151: the signed-in player who uploaded it (Discord sign-in), written by the server from the
   * session, never by the app. Reports show `playerName`; the typed reporter name is only for
   * records from before accounts. Information only.
   */
  playerId?: string;
  playerName?: string;
  /**
   * #151: the finished game's result, as the app saw it when uploading (the server indexes each
   * player's games from it without running the engine). Information only.
   */
  outcome?: { winner: PlayerId | null; reason: string };
  /**
   * M9a: set for a head to head game (two signed-in players online). The server wrote it, not a
   * browser, and both seats are humans with their player ids. Absent: a game against a bot.
   * Information only. `mode` stays Casual or Tournament.
   */
  h2h?: true;
  /**
   * M9a, head to head: how the game ended when it wasn't by the rules: `"claimed"` (the other
   * player was gone 5 minutes and this one claimed the win; the record ends with the gone
   * player's concede) or `"abandoned"` (both gone 30 minutes; no winner, and the game is
   * unfinished). Information only.
   */
  h2hEnd?: "claimed" | "abandoned";
  /**
   * M9b: a report (Report bug, Monster Island Mailbox, a crash) sent from a head to head game: the
   * game's id. The report is its own file holding the reporter's view only; the server's record of
   * that game has the whole game. Information only.
   */
  h2hGameId?: string;
  /**
   * #365 Kaiju Classroom: the player plays each bot turn first, in a sandbox, and the game compares
   * it with the bot's own turn. Such games are left out of win/loss statistics and achievements
   * (`excludedFromAchievements` is set with it). Information only: replay never reads it.
   */
  classroom?: true;
  /** #365: each compared bot turn, oldest first. Information only; replay never reads it. */
  classroomTurns?: ClassroomTurn[];
  /**
   * #478: the bot's advice at the player's own decisions in a Classroom game that the player
   * answered, oldest first. Information only; replay never reads it.
   */
  classroomAdvice?: ClassroomAdvice[];
  /**
   * #478 phase 4: a head to head game that allowed the Advisor (both players agreed); with it,
   * `excludedFromAchievements`. Its answers are in `classroomAdvice`. Information only.
   */
  advisor?: boolean;
  /**
   * #664 (Paul, Dec 14): Goldfish mode, one person playing both seats on one device (Hotseat);
   * with it, `excludedFromAchievements`. Information only.
   */
  goldfish?: boolean;
}

/** #478: why the player disagreed with the bot's advice (`other` comes with a note). */
export type AdviceReason = "wrongCard" | "wrongZone" | "wrongTiming" | "other";

/**
 * #478 phase 2c (Nov 20): the player's answer. `agree`: right move, right reason. `wrongReason`:
 * right move, wrong reason (a reason gap: the fix is a rule or its phrase, not the move).
 * `disagree`: wrong move.
 */
export type AdviceAnswer = "agree" | "wrongReason" | "disagree";

/**
 * #478: one piece of Classroom advice and the player's answer: at the position after
 * `actionIndex` actions, the bot (in the player's seat, with only what the player knows) would
 * have played `pick`, for the rules listed; the player agreed or disagreed.
 */
export interface ClassroomAdvice {
  actionIndex: number;
  player: PlayerId;
  turn: number;
  pick: Action;
  /** The pick and the alternatives as the battle log words them, with their win estimates. */
  pickLabel: string;
  alternatives: { label: string; visits: number; winRate: number | null }[];
  /** The rules that touched the decision: the play guides' ids, what they did, their sentences. */
  rules: { id: string; effect: string; text: string }[];
  answer: AdviceAnswer;
  /** With `disagree`: what was wrong with the move. */
  reason?: AdviceReason;
  /** The player's words: the real reason (`wrongReason`), or what they'd play and why (`disagree`). */
  note?: string;
  /** Phase 2b: the Why the Advisor showed, as the player read it. */
  why?: string;
  /** `BOT_VERSION` of the bot that advised. */
  botVersion?: string;
  /**
   * #478 phase 3 (Paul, Dec 13): with `disagree`, what the player allowed in Discord, the same
   * choice as Bad Bot! (#214): posted with the name, without it, or not publicly ("none"; still
   * saved and sent to the staff channels). Missing is "none".
   */
  community?: CommunityPost;
  /** ISO time the player answered. */
  at: string;
}

/** #365: how the player rated the bot's turn (`same`: the automatic same end position). */
export type ClassroomRating = "same" | "aboutSame" | "worse" | "better";

/**
 * One Kaiju Classroom turn (#365): the position (the record's state after `actionIndex` actions,
 * the start of the bot's main phase), the player's turn from it (played in a sandbox, never in
 * `actions`), the bot's own turn (`actions[actionIndex]` up to `botEndIndex`), the automatic
 * match and the player's rating.
 */
export interface ClassroomTurn {
  /** The game turn (7.1) and the bot's seat. */
  turn: number;
  player: PlayerId;
  /** The position both turns start from: the state after this many actions. */
  actionIndex: number;
  /** The player's turn: every action from the position to the end of its main phase. */
  playerActions: Action[];
  /** The same actions as the battle log words them. */
  playerLabels: string[];
  /** The bot's action that ended its main phase (its turn is `actionIndex` to this, inclusive). */
  botEndIndex?: number;
  /** Whether both turns ended in the same position (`samePosition`). */
  same?: boolean;
  /** Where the end positions differ (`positionDifferences`), when not the same. */
  differences?: string[];
  rating?: ClassroomRating;
  /** The player's "why" for a worse or better rating (also filed as Bad Bot! / Good Bot!). */
  reason?: string;
  /** `BOT_VERSION` of the bot that played the turn. */
  botVersion?: string;
  /** ISO time the player submitted their turn. */
  at: string;
}

/** A crash (#95): the error as `errors.ts` captured it, where the game was, and the last answer. */
export interface CrashEntry {
  message: string;
  stack?: string;
  /** A human action, the bot, or the page (`error` / `unhandledrejection`). */
  source: string;
  /** ISO time of the error. */
  at: string;
  /** The session position then. */
  actionIndex: number;
  /** #136: the turn and phase then ("Turn 6, Main phase"), for the staff channel's post. */
  when?: string;
  lastAnswer?: { action: Action; label: string; at: string; error?: string };
}

/**
 * One Bad Bot! or Good Bot! report (M13b): the bot action it marks and what the reporter said.
 * Entries from before Good Bot! have no `kind` and read as `"bad"`.
 */
/**
 * #214: what the reporter allowed in the community Discord channel (#bugs, #bot-feedback): their
 * name and note, the note without the name, or nothing. Absent (an app from before #214) is
 * `"none"`.
 */
export type CommunityPost = "named" | "anonymous" | "none";

export interface FeedbackEntry {
  /** Bad Bot! (a bad move) or Good Bot! (a good play to keep); absent means `"bad"`. */
  kind?: "bad" | "good";
  /** The marked bot action's index in `actions`. */
  actionIndex: number;
  /** The action in battle-log wording ("Bot (Hard): Play Scale Attack"), with turn and phase. */
  label: string;
  text: string;
  /** The reporter's name (M9 fills it from the signed-in account). */
  reporter: string;
  /** ISO time of the report. */
  at: string;
  /** #214: the community #bot-feedback post the reporter allowed. */
  community?: CommunityPost;
  /**
   * #365: filed from a Kaiju Classroom rating: the index of its turn in `classroomTurns` (the
   * marked action is the bot's first main-phase move, so the position is the classroom's).
   */
  classroomTurn?: number;
}

/** One Report bug note (M13b): where the game was and what went wrong. */
export interface BugReport {
  /** The session position when the report was made. */
  actionIndex: number;
  /** #136: the turn and phase then ("Turn 6, Main phase"), for the staff channel's post. */
  when?: string;
  text: string;
  reporter: string;
  /** ISO time of the report. */
  at: string;
  /** #214: the community #bugs post the reporter allowed. */
  community?: CommunityPost;
  /** #105: the choice open when the report was made, as the player saw it. */
  choice?: { kind: string; heading: string; options: string[] };
  /**
   * #105: the reporter's last answer, kept even when applying it threw (that action is never in
   * `actions`), with the error then.
   */
  lastAnswer?: { action: Action; label: string; at: string; error?: string };
  /** #105: the last error in the page since the game started (a thrown action, the bot, uncaught). */
  lastError?: { message: string; stack?: string; source: string; at: string };
}

/**
 * One Monster Island Mailbox suggestion (#107): an idea or improvement, not a bug. `actionIndex`
 * is the session position when it was sent; it isn't about that moment of the game.
 */
export interface IdeaEntry {
  kind: "idea";
  actionIndex: number;
  text: string;
  reporter: string;
  /** ISO time of the suggestion. */
  at: string;
}

/** One undo (M5h #10): the action taken back, and where it was in the record. */
export interface UndoEntry {
  player: PlayerId;
  /** ISO time of the undo. */
  at: string;
  /** The taken-back action's index in `actions` when it was taken back. */
  index: number;
  action: Action;
  /** How the log read the action (`actionLabel`), kept since its state is gone. */
  label: string;
}

export type MatchMode = "casual" | "tournament";

/** One seat of a recorded game (M6d). */
export type SeatRecord =
  | {
      kind: "human";
      /** M9a, head to head: the signed-in player in this seat and their name, from the server. */
      playerId?: string;
      playerName?: string;
    }
  | {
      kind: "bot";
      /** Bot name, e.g. "ismcts". */
      bot: string;
      settings: Record<string, number | string | boolean>;
    };

/** One player's deck check at game start (spec "Setup", step 1). */
export interface DeckLegality {
  player: PlayerId;
  legal: boolean;
  /** Failed rule numbers, e.g. ["6.1.1.4", "Restriction list"]. */
  failedRules: string[];
  /** The date the deck was checked against (restriction lists depend on it). */
  asOf: string;
}

/** Validates both decks of a game on `asOf` (spec "Setup", step 1). */
export function deckLegalityFor(
  decks: readonly PlayerSetup[],
  asOf: Date,
): DeckLegality[] {
  return decks.map((deck) => {
    const validation = validateDeck(deck, asOf);
    return {
      player: deck.id,
      legal: validation.legal,
      failedRules: failedRules(validation),
      asOf: asOf.toISOString().slice(0, 10),
    };
  });
}

/** A new game, advanced to its first decision. */
export function startGame(
  record: Pick<
    GameRecord,
    | "seed"
    | "decks"
    | "confirmSingleTarget"
    | "confirmSingleOption"
    | "chooseEvolveOrder"
    | "firstPick"
  >,
): GameState {
  return advanceToDecision(
    createGame({
      seed: record.seed,
      players: record.decks,
      ...(record.confirmSingleTarget
        ? { confirmSingleTarget: record.confirmSingleTarget }
        : {}),
      ...(record.confirmSingleOption
        ? { confirmSingleOption: record.confirmSingleOption }
        : {}),
      ...(record.chooseEvolveOrder
        ? { chooseEvolveOrder: record.chooseEvolveOrder }
        : {}),
      ...(record.firstPick ? { firstPick: record.firstPick } : {}),
    }),
  );
}

/**
 * Rebuilds the state after the first `upToIndex` actions (default: all of them): `createGame`,
 * then each action, with `advanceToDecision` between actions to reach the next decision.
 */
export function replay(
  record: GameRecord,
  upToIndex = record.actions.length,
): GameState {
  let state = startGame(record);
  for (const action of record.actions.slice(0, upToIndex)) {
    state = advanceToDecision(applyAction(state, action));
  }
  return state;
}

/** Every state of a record: index `i` is the state after `i` actions. */
export function replayAll(record: GameRecord): GameState[] {
  const states = [startGame(record)];
  for (const action of record.actions) {
    states.push(
      advanceToDecision(
        applyAction(states[states.length - 1] as GameState, action),
      ),
    );
  }
  return states;
}
