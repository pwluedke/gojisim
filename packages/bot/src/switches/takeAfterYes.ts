import { defineSwitch } from "./define";

/**
 * Card rule 38 (#566): 1 takes a card at an Evolution search; 0 (the default since its position
 * check: at d8e97483@31 it fired on 48% of seeds, under the 50% line, 40 vs 40) off. Its full-game
 * arm on the mx set read 112 vs 108 of 216 (+4); there was no guard-set arm.
 */
export default defineSwitch({
  name: "takeAfterYes",
  default: 1,
  group: "cardRules",
  option: "takeAfterYes",
  what: "Card rule 38: at an Evolution search of your deck (12.6.2), which only your Yes to the Evolution starts, take a card when one can be taken: finding nothing is removed. The Yes already chose to evolve; finding nothing after it is a No that also shuffles your deck. Any deck.",
  from: "#566",
  // On under shadow mode (Paul, Dec 10, decision 896): a group proposal from a tester Bad Bot! report (#566),
  // turned on with its check reported, not blocking.
  status: "built",
});
