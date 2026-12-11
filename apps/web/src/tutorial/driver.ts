/**
 * #624 PR 2: the tutorial's game, one script step at a time. Pure: the screen keeps a
 * `TutorialRun` and asks this module what the player may do now and what comes next.
 *
 * Only the scripted move is allowed on the player's steps; the bot's steps play themselves, each
 * with its caption. Nothing here stores a record; a Report bug sends one (`tutorialRecord`).
 */
import {
  advanceToDecision,
  applyAction,
  type Action,
  type BugReport,
  type GameRecord,
  type GameState,
  type PlayerSetup,
  resolveStep,
  type ScriptStep,
  scriptDecks,
  scriptFirstPick,
  scriptStart,
  type TutorialScript,
} from "@gojisim/engine";

export type Starters = Record<"esd01" | "esd02", Omit<PlayerSetup, "id">>;

export interface TutorialRun {
  script: TutorialScript;
  state: GameState;
  /** The next step to play (`script.steps.length` once every step is played). */
  index: number;
  /** The bot's last caption, shown until the player's next move. */
  caption: string | null;
  /** Every move played so far, for a report's record. */
  actions: Action[];
}

export function startRun(
  script: TutorialScript,
  starters: Starters,
): TutorialRun {
  return {
    script,
    state: scriptStart(script, starters),
    index: 0,
    caption: null,
    actions: [],
  };
}

export function currentStep(run: TutorialRun): ScriptStep | null {
  return run.script.steps[run.index] ?? null;
}

/** The moves the player may make now: the scripted one on a player step, none otherwise. */
export function allowedMoves(run: TutorialRun): Action[] {
  const step = currentStep(run);
  if (!step || step.who !== "player") return [];
  return [resolveStep(run.state, run.script, step, run.index)];
}

/** Whether the next step is the bot's (the screen plays it after a short pause). */
export function botToMove(run: TutorialRun): boolean {
  return currentStep(run)?.who === "bot";
}

/** The run after its next step: the bot's, or the player's (only the scripted move counts). */
export function playStep(run: TutorialRun, chosen?: Action): TutorialRun {
  const step = currentStep(run);
  if (!step) return run;
  const scripted = resolveStep(run.state, run.script, step, run.index);
  if (
    step.who === "player" &&
    chosen &&
    JSON.stringify(chosen) !== JSON.stringify(scripted)
  )
    return run;
  return {
    ...run,
    state: advanceToDecision(applyAction(run.state, scripted)),
    index: run.index + 1,
    caption: step.who === "bot" ? step.coach : null,
    actions: [...run.actions, scripted],
  };
}

/**
 * #624 PR 4: the game so far as a record, for a Report bug from the tutorial: it replays the
 * moves played (the script's seed, decks and First / Second pick), and is marked `tutorial`, so the
 * server keeps it out of My games and stats and its post goes to Paul.
 */
export function tutorialRecord(
  run: TutorialRun,
  starters: Starters,
  report: BugReport,
  gameId: string = crypto.randomUUID(),
): GameRecord {
  return {
    version: 1,
    gameId,
    seed: run.script.seed,
    decks: scriptDecks(run.script, starters),
    firstPick: scriptFirstPick(run.script, starters),
    actions: run.actions,
    tutorial: { script: run.script.id, step: run.index },
    bugReports: [report],
  };
}

/** Every step played: the script's end (the player's win). */
export function finished(run: TutorialRun): boolean {
  return run.index >= run.script.steps.length;
}
