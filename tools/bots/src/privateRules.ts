import { existsSync } from "node:fs";

/**
 * Private rules (Paul, Dec 6, the combo lines): when the gitignored `private/` checkout of
 * gojisim-private is at the repo root (bot-check.yml checks it out there), its rules entry is
 * loaded before any game, and its rules and switches register themselves (`defineRule`,
 * `registerSwitch`). Without the checkout nothing loads, and the bots play as before. Imported
 * first by the tools that run the bot.
 */
const entry = new URL(
  "../../../private/packages/bot/src/rules/index.ts",
  import.meta.url,
);

/** Whether private rules were loaded (for the run's summary). */
export const PRIVATE_RULES_LOADED = existsSync(entry);
if (PRIVATE_RULES_LOADED) await import(entry.href);
