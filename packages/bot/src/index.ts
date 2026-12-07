import { ENGINE_DEPENDENCIES, ENGINE_PACKAGE } from "@gojisim/engine";
import { randomBot, weightedBot } from "./baseline";
import {
  easyBot,
  hardBot,
  m12Bot,
  mediumBot,
  openBot,
  PRESETS,
} from "./difficulty";
import { greedyBot } from "./greedy";
import { ismctsBot } from "./ismcts";
import type { Bot } from "./types";

export const BOT_PACKAGE = "@gojisim/bot";

/** Set at build time from the commit (`apps/web/botVersion.ts`, Vite's `define`). */
declare const __BOT_VERSION__: string | undefined;

/**
 * #365: the bot's version, saved with each Kaiju Classroom turn so `/results` can chart the
 * agreement by version: `<commit date>-<short SHA>` of the build (`2026-12-02-4b11814`), set by
 * the web app's build, not edited by hand (two bot PRs that each bumped it always conflicted).
 * `dev` where nothing sets it (the bot's own tests, the bot tools). Old records keep the
 * versions they were saved with (`2026-12-02zc` and before).
 */
export const BOT_VERSION: string =
  typeof __BOT_VERSION__ === "string" ? __BOT_VERSION__ : "dev";

export const BOT_DEPENDENCIES: readonly string[] = [
  ENGINE_PACKAGE,
  ...ENGINE_DEPENDENCIES,
];

export * from "./baseline";
export * from "./cardRules";
export * from "./deckGuess";
export * from "./determinize";
export * from "./difficulty";
export * from "./evaluate";
export * from "./greedy";
export * from "./input";
export * from "./ismcts";
export { findSwitch, registeredSwitches } from "./registry/switches";
export * from "./prune";
export * from "./trace";
export * from "./recognizer";
export * from "./types";

/** Bots by name, for the tournament harness. */
export const BOTS: Record<string, Bot> = {
  random: randomBot,
  weighted: weightedBot,
  greedy: greedyBot,
  ismcts: ismctsBot,
  easy: easyBot,
  medium: mediumBot,
  hard: hardBot,
  // M13a: the search bot before M13a, at each preset, to compare against.
  "easy-m12": m12Bot("easy-m12", PRESETS.easy),
  "medium-m12": m12Bot("medium-m12", PRESETS.medium),
  "hard-m12": m12Bot("hard-m12", PRESETS.hard),
  // Q42: the current Hard with its opponent's decklist, for the hidden-decklist value test.
  "hard-open": openBot("hard-open", PRESETS.hard),
};
export * from "./rules";
export { adviceStory, deckGoal, noRuleLine, type StoryInput } from "./story";
