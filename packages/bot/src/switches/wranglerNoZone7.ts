import { defineSwitch } from "./define";

/** #789 (R-113): 1 (the default) keeps the Wrangler out of zone 7 with their monster in zone 8 against a Landing deck; 0 off. */
export default defineSwitch({
  name: "wranglerNoZone7",
  default: 1,
  group: "wrangler",
  option: "noZone7",
  what: "With the opponent's monster in zone 8 and not countered, against a deck with Godzilla Landing EBP01-030 (their known list, or live a red Godzilla monster in play), the Wrangler doesn't invade into zone 7: their Landing would push its monster on into zone 8, where it becomes their removal. An invasion that wins now still goes. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#789",
  // A tester's idea, on Paul's approval (R-113, Dec 22, decision 909): the check is recorded, not a gate.
  status: "built",
});
