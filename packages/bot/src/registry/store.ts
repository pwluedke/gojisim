import type { Rule } from "../rules/defineRule";

/** Every registered rule, by id. A rule file registers itself when it's imported (`defineRule`). */
const STORE = new Map<string, Rule>();

/** Adds a rule. A second registration of the same id is ignored (the module was imported twice). */
export function registerRule(rule: Rule): void {
  if (!STORE.has(rule.id)) STORE.set(rule.id, rule);
}

/**
 * The registered rules, sorted by id: never import order, since a line-by-line merge can put
 * `registry/rules.ts`'s lines in any order. The runner orders each place's rules by `order`, then
 * id. Read when the rules run, not when a module loads, so every rule file has registered by then.
 */
export function allRules(): readonly Rule[] {
  return [...STORE.values()].sort((a, b) => a.id.localeCompare(b.id));
}
