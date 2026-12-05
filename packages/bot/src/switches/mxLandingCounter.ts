import { defineSwitch } from "./define";

/** #334: 1 (the default) pushes with Godzilla Landing only when a counter that holds follows; 0 off. */
export default defineSwitch({
  name: "mxLandingCounter",
  default: 1,
  group: "mxPlan",
  option: "landingCounter",
  what: "The Monster X plan's Landing rule (rule 9) with the counter checked (#334): Godzilla Landing EBP01-030 is favored over passing only when, played out, this turn's counter is made after it (at once or with one more play), against the opponent's threat plus the rage their monster can add in the counter phase (Giant Unknown Creature EBP02-001: +1 rage for a discarded strategy card, counted whenever they hold a card). Otherwise the Landing is argued against and passing may go. This needs version 2 of the Monster X plan (`mxPlan` set to 2).",
  from: "#334",
  status: "built",
});
