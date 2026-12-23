import type { Action } from "@gojisim/engine";
import {
  type CardRule,
  type CardRuleContext,
  type PlanRule,
  type PlanRuleContext,
  type Rule,
  ruleOn,
} from "../rules/defineRule";
import "./rules";
import { allRules } from "./store";

/** The registered rules of one place, switched on, lowest `order` first. */
function rulesAt<W extends Rule["where"]>(
  where: W,
  options: Readonly<Record<string, unknown>> | undefined,
  rules: readonly Rule[],
): Extract<Rule, { where: W }>[] {
  return rules
    .filter((r): r is Extract<Rule, { where: W }> => r.where === where)
    .filter((r) => ruleOn(r, options))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/**
 * A plan's registered rules, after its own body: each adds to the verdict. Then the plan's own
 * guards again: never argue against, nor prune, every move but conceding. With no rules
 * registered for the plan, the verdict is returned as it came.
 */
export function runPlanRules<
  V extends {
    against: Set<Action>;
    rescued: Set<Action>;
    pruned?: Set<Action>;
  },
>(
  where: PlanRule["where"],
  verdict: V,
  ctx: Omit<PlanRuleContext, "against" | "rescued" | "pruned">,
  options: Readonly<Record<string, unknown>> | undefined,
  rules: readonly Rule[] = allRules(),
): V {
  const mine = rulesAt(where, options, rules);
  if (mine.length === 0) return verdict;
  // Only a plan with hard rules (the Wrangler plan) has a pruned set; the search reads no other.
  const { pruned } = verdict;
  for (const rule of mine)
    rule.apply({
      ...ctx,
      against: verdict.against,
      rescued: verdict.rescued,
      pruned,
      options,
    });
  const { actions } = ctx;
  if (actions.every((a) => a.type === "concede" || verdict.against.has(a)))
    verdict.against.clear();
  if (pruned && actions.every((a) => a.type === "concede" || pruned.has(a)))
    pruned.clear();
  return verdict;
}

/**
 * The card rules' registered removals, each with its id (for the trace's `add`) and whether it
 * outranks card rule 7 (`outranksRule7`).
 */
export function cardRuleRemovals(
  ctx: CardRuleContext,
  options: Readonly<Record<string, unknown>> | undefined,
  rules: readonly Rule[] = allRules(),
): [
  id: string,
  removed: Action[],
  outranksRule7: boolean,
  keepUnderRule7: boolean,
][] {
  return rulesAt("cardRulesDead", options, rules).map((rule: CardRule) => [
    rule.id,
    [...rule.apply(ctx)],
    rule.outranksRule7 === true,
    rule.keepUnderRule7 === true,
  ]);
}
