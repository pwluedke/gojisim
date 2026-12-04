import { defineSwitch } from "./define";

/** Card rule 39 (#448): 1 (the default) takes an invasion that strips the opponent; 0 off. */
export default defineSwitch({
  name: "invadeDisrupts",
  default: 1,
  group: "cardRules",
  option: "invadeDisrupts",
  what: "Card rule 39: on your turn, an invasion whose [invading] ability destroys battle cards of the opponent's or cuts their hand, and takes away their counter (their counter power reached your threat before and falls below it after), is taken: every other move waits, and card rule 7's ways to make your own counter stand down. Measured by playing the invasion out (its choices on their first option). Any deck.",
  from: "#448",
  status: "built",
});
