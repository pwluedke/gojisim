import { defineSwitch } from "./define";

/**
 * Card rule 39 (#448): 1 takes an invasion that takes away the opponent's counter; 0 (the default
 * since its position check: at 330ee5c5@57 it fired on 100% of seeds and lost, 3 vs 4 of 40) off.
 */
export default defineSwitch({
  name: "invadeDisrupts",
  default: 1,
  group: "cardRules",
  option: "invadeDisrupts",
  what: "Card rule 39: on your turn, an invasion whose [invading] ability destroys battle cards of the opponent's or cuts their hand, and takes away their counter (their counter power reached your threat before and falls below it after), is taken: every other move waits, and card rule 7's ways to make your own counter stand down. Measured by playing the invasion out (its choices on their first option). Any deck.",
  from: "#448",
  // On under shadow mode (Paul, Dec 10, decision 896): a group proposal from a tester Bad Bot! report (#448),
  // turned on with its check reported, not blocking.
  status: "built",
});
