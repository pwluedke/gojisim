import { defineSwitch } from "./define";

/** #796 (R-115): 1 (the default) removes a Godzilla Landing push that leads to no counter this turn; 0 off. */
export default defineSwitch({
  name: "wranglerNoIdlePush",
  default: 1,
  group: "wrangler",
  option: "noIdlePush",
  what: "Godzilla Landing EBP01-030 is the Wrangler's engine for later counters, not a way to cycle the hand: a Landing push that card rule 42 finds idle (no counter made or in reach after it this turn) is removed, not just argued against. That includes mill chance's push one rage short of the counter. It stays against Monster X while `wranglerPushMonsterX` is on. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#796",
  // A tester's idea, on Paul's approval (R-115, Dec 23, decision 909): the check is recorded, not a gate.
  status: "built",
});
