import type { Action, GameState, PlayerId } from "@gojisim/engine";
import { registerRule } from "../registry/store";
import { SWITCHES } from "../switches";
import type { Decklist } from "../types";

/**
 * Where a rule runs: after a plan's own body (its verdict's sets), or with the card rules'
 * removed moves (`cardRulesDead`).
 */
export type RuleWhere = "wrangler" | "tangler" | "spaceg" | "cardRulesDead";

/** What a plan rule sees: the position and the plan's verdict so far, which it adds to. */
export interface PlanRuleContext {
  state: GameState;
  actions: readonly Action[];
  me: PlayerId;
  own: Decklist | undefined;
  /** The opponent's decklist, when known. */
  theirs: Decklist | undefined;
  /** Moves argued against (`mark(against, a, id, "against")`). */
  against: Set<Action>;
  /** Moves freed from the general rules' holds (`mark(rescued, a, id, "freed")`). */
  rescued: Set<Action>;
  /** Moves removed outright: the Wrangler plan's hard rules; `undefined` for a plan without them. */
  pruned: Set<Action> | undefined;
}

/** What a card rule sees. It returns the moves it removes. */
export interface CardRuleContext {
  state: GameState;
  actions: readonly Action[];
  me: PlayerId;
  own: Decklist | undefined;
}

interface RuleBase {
  /** The rule's id, as the decision trace reports it ("Wrangler plan stop churn"). */
  id: string;
  /** The switch that turns it off (its file in `src/switches/`; every new rule has one). */
  switch: string;
  /** Rules of one place run lowest first, after the place's own body. */
  order: number;
  /** Finishes "It plays this because …" (lowercase start, no final period). */
  chose: string;
  /** Finishes "It doesn't do that because …" (lowercase start, no final period). */
  leftOut: string;
}

export interface PlanRule extends RuleBase {
  where: "wrangler" | "tangler" | "spaceg";
  apply(ctx: PlanRuleContext): void;
}

export interface CardRule extends RuleBase {
  where: "cardRulesDead";
  apply(ctx: CardRuleContext): Iterable<Action>;
  /**
   * When this rule removes a move, card rule 7 (take a way to make the counter or block zone 8)
   * stands down for this decision: the rule's pick outranks those ways (#448).
   */
  outranksRule7?: true;
}

export type Rule = PlanRule | CardRule;

/**
 * A rule in its own file (Paul, Dec 2): adding one touches only new files plus one import line in
 * `registry/rules.ts` (`import "../rules/<file>";`), a file of import lines alone that git merges
 * line by line (`merge=union`). Defining the rule registers it. Its phrases and switch live here,
 * not in `RULE_PHRASES` or the trace's switch map.
 */
export function defineRule<R extends Rule>(rule: R): R {
  registerRule(rule);
  return rule;
}

/** Whether a rule's switch is on in a plan's or the card rules' options (on unless set false). */
export function ruleOn(
  rule: Rule,
  options: Readonly<Record<string, unknown>> | undefined,
): boolean {
  const sw = SWITCHES.find((s) => s.name === rule.switch);
  const key = sw && "option" in sw ? sw.option : rule.switch;
  return options?.[key] !== false;
}
