import { ismctsBot } from "./ismcts";
import { SWITCH_DEFAULTS } from "./switches/settings";
import type { Bot, BotSettings } from "./types";

/** Iterations at difficulty 100 (the full search), tuned so `hard` stays under 1 s per decision. */
export const FULL_ITERATIONS = 1000;

/**
 * M13c (#75, the project manager's call): the virtual visits a new node starts with from Hard up. 51.5 % over
 * Hard at matched search counts and Flying Form fixed; not trialed at Medium, worse at Easy.
 */
export const HARD_PRIOR_VISITS = 20;

/**
 * #658 (Paul, Dec 14, option a; switch `hardSearch`): from Hard (Level 90) up, this many times the
 * searches. 3,000 searches beat 1,000 by 100 to 85 of 168 (fixed counts). Paul, Dec 21: Level 100
 * too, so it's never weaker than Level 90.
 */
export const HARD_SEARCH_FACTOR = 3;
/** #658: the time cap per decision from Hard up, in ms (Easy and Medium keep 1 s). */
export const HARD_MAX_MS = 3000;
/**
 * Paul, Dec 21: Level 100's cap, a safety only, so a desktop reaches its full 3,000 searches
 * (a median of about 5 s per decision on the Mac).
 */
export const TOP_MAX_MS = 10000;

/** Difficulty presets (M6c). */
export const PRESETS = { easy: 20, medium: 55, hard: 90 } as const;

/**
 * The difficulty slider, 0 to 100 (M6c), as ISMCTS settings. Lower difficulty means fewer
 * iterations, a higher temperature (a looser pick among visited actions) and a higher chance to
 * blunder (play a plausible move without searching, #132). 0 is close to random play; 100 is the full
 * search. M13a: from Medium up, dead strategy activations are pruned at the root (`prune.ts`).
 * M13c (#75): from Hard up, new search nodes start with `HARD_PRIOR_VISITS` virtual visits at
 * their static evaluation; Easy and Medium keep none. #175: from Hard up, the play rules act at
 * the root (`rules.ts`). #191: from Hard up, the deck recognizer draws the opponent's hidden cards
 * toward a recognized archetype (`recognizer.ts`). Nov 12: from Medium up, the card-play rules
 * (`cardRules.ts`), without the rest of the play rules.
 */
export function difficultySettings(
  difficulty: number,
  /** The bot's settings, for the `hardSearch` switch (its default where unset). */
  switches: Readonly<Record<string, unknown>> = {},
): {
  iterations: number;
  temperature: number;
  blunder: number;
  maxMs: number;
  prune: number;
  priorVisits: number;
  rules: number;
  recognizer: number;
  cardRules: number;
} {
  const t = Math.max(0, Math.min(100, difficulty)) / 100;
  const round = (x: number) => Math.round(x * 1000) / 1000;
  const hard =
    difficulty >= PRESETS.hard &&
    Number(switches["hardSearch"] ?? SWITCH_DEFAULTS.hardSearch) > 0;
  const iterations = Math.round(4 + (FULL_ITERATIONS - 4) * t * t);
  return {
    iterations: hard ? iterations * HARD_SEARCH_FACTOR : iterations,
    temperature: round(1 - t),
    blunder: round(0.6 * (1 - t) * (1 - t)),
    maxMs: hard ? (difficulty >= 100 ? TOP_MAX_MS : HARD_MAX_MS) : 1000,
    prune: difficulty >= PRESETS.medium ? 1 : 0,
    priorVisits: difficulty >= PRESETS.hard ? HARD_PRIOR_VISITS : 0,
    rules: difficulty >= PRESETS.hard ? 1 : 0,
    recognizer: difficulty >= PRESETS.hard ? 1 : 0,
    // Nov 12: the card-play rules from Medium up (`cardRules.ts`); Hard has them with `rules`.
    cardRules: difficulty >= PRESETS.medium ? 1 : 0,
  };
}

/** An ISMCTS bot at a fixed difficulty; a `difficulty` setting overrides it. */
export function difficultyBot(name: string, difficulty: number): Bot {
  return {
    name,
    chooseAction: (input) => {
      const level = Number(input.settings["difficulty"] ?? difficulty);
      const settings: BotSettings = {
        ...difficultySettings(level, input.settings),
        ...input.settings,
      };
      return ismctsBot.chooseAction({ ...input, settings });
    },
  };
}

export const easyBot = difficultyBot("easy", PRESETS.easy);
export const mediumBot = difficultyBot("medium", PRESETS.medium);
export const hardBot = difficultyBot("hard", PRESETS.hard);

/**
 * The search bot as it was before M13a: no pruning, weighted rollouts, and both decklists known
 * (as before Q42). M13a's tournaments compare against it (`pnpm bots --b hard-m12`); explicit
 * settings still win.
 */
export const M12_SETTINGS: BotSettings = {
  prune: 0,
  rollout: "weighted",
  // M13c: nor the progressive bias Hard gained (#75).
  priorVisits: 0,
};
export function m12Bot(name: string, difficulty: number): Bot {
  const bot = difficultyBot(name, difficulty);
  return {
    name,
    knowsDecklists: true,
    chooseAction: (input) =>
      bot.chooseAction({
        ...input,
        settings: { ...M12_SETTINGS, ...input.settings },
      }),
  };
}

/**
 * Tools only: a difficulty bot that also knows its opponent's decklist (as before Q42), for the
 * value test of hidden decklists and old comparisons (`hard-open`).
 */
export function openBot(name: string, difficulty: number): Bot {
  return { ...difficultyBot(name, difficulty), knowsDecklists: true };
}
