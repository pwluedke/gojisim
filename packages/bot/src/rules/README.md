# Bot rules in their own files

Paul's no-conflict plan (Dec 2): a new rule touches only new files, plus one import line and one list line in `src/registry/rules.ts`. Git merges that file line by line (`merge=union` in `.gitattributes`), so two PRs that each add a rule merge without hand edits.

## Adding a rule

1. Its switch: a file in `src/switches/` (`defineSwitch`, default on, status **built**), then `pnpm switches`. See `SWITCHES.md`.
2. The rule: `src/rules/<name>.ts`.

   ```ts
   import { mark } from "../trace";
   import { defineRule } from "./defineRule";

   export default defineRule({
     id: "Wrangler plan <what it does>", // what the decision trace reports
     where: "wrangler", // or "tangler", "spaceg", "cardRulesDead"
     order: 10, // rules of one place run lowest first, after the plan's own body
     switch: "wrangler<What>", // its switch file's name
     chose: "…", // finishes "It plays this because …" (lowercase, no final period)
     leftOut: "…", // finishes "It doesn't do that because …"
     apply({ state, actions, me, against, rescued, pruned }) {
       for (const a of actions)
         if (/* … */ false)
           mark(against, a, "Wrangler plan <what it does>", "against");
     },
   });
   ```

   A plan rule adds to the plan's verdict: `against` (argued against), `rescued` (freed from the general rules' holds), and, in the Wrangler plan only, `pruned` (removed outright). A `cardRulesDead` rule returns the moves it removes. Its switch is read for it: the rule runs only while the switch is on.

3. Register it in `src/registry/rules.ts`: one import line, one list line, each in name order, each on one line (Prettier skips that file).
4. Its test: `src/rules/<name>.test.ts`, with positions from `src/testkit/` (`wrangler.ts`: `position`, `add`, `ofCard`, `WRANGLER`; `cardRules.ts`: `withGodzilla1995`, `DECKS`, `add`). Cite the Comprehensive Rules number it follows.

`src/registry/registry.test.ts` checks that every rule file is registered, each id once, with a real switch and its own phrases.

## What not to edit

Don't add a new rule's id to `RULE_PHRASES` (`rulePhrases.ts`) or the trace's switch map (`trace.ts`), and don't add an option to a plan's options list: the rule's file carries all of that. Those lists hold the rules from before this change, which stay where they are.

## After a merge

GitHub's merge button doesn't use `merge=union` (tried Dec 2). After another bot PR lands, your PR shows a conflict on GitHub; `git merge origin/main` locally merges the lists with no hand edits. Then push.
