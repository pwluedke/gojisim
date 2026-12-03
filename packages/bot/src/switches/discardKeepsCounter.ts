import { defineSwitch } from "./define";

/** Card rule 37 (#477): 1 (the default) keeps the card this turn's counter needs at a discard pick; 0 off. */
export default defineSwitch({
  name: "discardKeepsCounter",
  default: 1,
  group: "cardRules",
  option: "discardKeepsCounter",
  what: "Card rule 37: at a discard pick from your hand (5.7.1) on your turn, without this turn's counter made, don't discard the card your counter needs. A pick after which no single play (a battle card, a monster or a strategy card) makes this turn's counter is removed, while another pick leaves one. Any deck.",
  from: "#477",
  status: "built",
});
