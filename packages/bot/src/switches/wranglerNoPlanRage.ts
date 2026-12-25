import { defineSwitch } from "./define";

/** #841 (R-128): 1 (the default) rages the Wrangler's spare monster cards after its first turn while it has no battle card to play; 0 off. */
export default defineSwitch({
  name: "wranglerNoPlanRage",
  default: 1,
  group: "wrangler",
  option: "noPlanRage",
  what: "In the Wrangler mirror, after the bot's first turn (from turn 3), with no battle card it can play and no counter made: every rage discard of a monster card the plan doesn't keep (Godzilla (2004) EBP01-008 while `wranglerV23` is on, Godzilla (2001) EBP03-004 while `wranglerHold2001` is on) is freed, and the bot doesn't pass while one is left (3.4.5). Conserve rage (`wranglerConserveRage`, #789) held them back; with no plan there's nothing to save rage for, and Godzilla Against Mechagodzilla EBP01-073 needs the monster cards in the discard pile. The first turn is `wranglerDigSpend`'s. Needs version 2 of the Wrangler plan.",
  from: "#841",
  // A tester's idea, auto-approved (R-128, decision 909): the check is recorded, not a gate.
  status: "built",
});
