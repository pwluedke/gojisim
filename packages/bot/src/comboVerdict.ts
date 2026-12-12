import type { Action, GameState, PlayerId } from "@gojisim/engine";
import type { Decklist } from "./types";
import { runPlanRules } from "./registry/run";

/**
 * #493-#496: the play guides' combo lines for decks with or without a plan of their own (Monster X,
 * Red Fest, King Ghidorah, Bungler). Their rules live in gojisim-private and register at `combo`;
 * each checks its own deck. A preference like the plans: the moves argued against. With no rule
 * registered there (the web bot, which never loads the private rules), nothing is.
 */
export function comboVerdict(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  own: Decklist | undefined,
  theirs: Decklist | undefined,
  options: Readonly<Record<string, unknown>> | undefined,
): Set<Action> {
  if (state.turnPlayer !== me || state.pendingChoice) return new Set();
  return runPlanRules(
    "combo",
    { against: new Set<Action>(), rescued: new Set<Action>() },
    { state, actions, me, own, theirs },
    options,
  ).against;
}
