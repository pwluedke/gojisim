// Every rule in its own file (`src/rules/`, `defineRule`). One import line and one list line per
// rule, each sorted by name. Git merges this file line by line (`merge=union` in
// `.gitattributes`), so two PRs that each add a rule don't conflict here, and Prettier leaves it
// alone (`.prettierignore`) so no entry ever spans two lines. Keep every entry on one line.
import type { Rule } from "../rules/defineRule";
import discardKeepsCounter from "../rules/discardKeepsCounter";
import invadeDisrupts from "../rules/invadeDisrupts";
import wranglerCounteredAnyway from "../rules/wranglerCounteredAnyway";

export const RULES: readonly Rule[] = [
  discardKeepsCounter,
  invadeDisrupts,
  wranglerCounteredAnyway,
];
