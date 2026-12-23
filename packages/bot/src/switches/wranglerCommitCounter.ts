import { defineSwitch } from "./define";

/** #789 (R-113): 1 (the default) finishes a counter the turn's Landing push paid toward; 0 off. */
export default defineSwitch({
  name: "wranglerCommitCounter",
  default: 1,
  group: "wrangler",
  option: "commitCounter",
  what: "Commit or conserve: once the Wrangler has pushed with Godzilla Landing EBP01-030 this turn and the counter is still in reach this turn (directly, or with the rage the rank I Godzilla (1954)'s counter-phase mill adds), it doesn't pass, so it pays the rage the counter needs instead of leaving the push spent for nothing. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#789",
  // A tester's idea, on Paul's approval (R-113, Dec 22, decision 909): the check is recorded, not a gate.
  status: "built",
});
