/**
 * #624 PR 2: the tutorial's game, one script step at a time. Pure: the screen keeps a
 * `TutorialRun` and asks this module what the player may do now and what comes next.
 *
 * Only the scripted move is allowed on the player's steps; the bot's steps play themselves, each
 * with its caption. Nothing here stores a record.
 */
import {
  advanceToDecision,
  applyAction,
  type Action,
  type GameState,
  type PlayerSetup,
  resolveStep,
  type ScriptStep,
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
  };
}

/** Every step played: the script's end (the player's win). */
export function finished(run: TutorialRun): boolean {
  return run.index >= run.script.steps.length;
}
