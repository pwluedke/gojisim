import { defineSwitch } from "./define";

/** Card rule 38 (#566): 1 (the default) takes a card at an Evolution search; 0 off. */
export default defineSwitch({
  name: "takeAfterYes",
  default: 1,
  group: "cardRules",
  option: "takeAfterYes",
  what: "Card rule 38: at an Evolution search of your deck (12.6.2), which only your Yes to the Evolution starts, take a card when one can be taken: finding nothing is removed. The Yes already chose to evolve; finding nothing after it is a No that also shuffles your deck. Any deck.",
  from: "#566",
  status: "built",
});
