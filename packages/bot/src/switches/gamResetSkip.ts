import { defineSwitch } from "./define";

/** #828 (R-122): 1 (the default) skips Godzilla Against Mechagodzilla's rage reset while your counter already lands; 0 off. */
export default defineSwitch({
  name: "gamResetSkip",
  default: 1,
  group: "cardRules",
  option: "gamResetSkip",
  what: "Card rule 55: Godzilla Against Mechagodzilla EBP01-073's reset of the opponent's rage (10.5.4) costs a monster card from your discard pile, and on your turn it only matters for this turn's counter (their rage is part of their threat; it resets at the start of their turn anyway, 7.2.4). While your counter already lands with their rage counted, \"yes\" is left out. When the counter needs it, or on their turn, the search decides.",
  from: "#828",
  // A tester's report, auto-approved (R-122, Dec 23, decision 909): the check is recorded, not a gate.
  status: "built",
});
