import { defineSwitch } from "./define";

/** Card rule 41 (#621, R-79): 1 (the default) leaves a battle card placed this turn alone while an empty zone is legal; 0 off. */
export default defineSwitch({
  name: "noStackFresh",
  default: 1,
  group: "cardRules",
  option: "noStackFresh",
  what: "Card rule 41: don't play a battle card into a zone holding one of your battle cards that you placed this turn while the card can be played into an empty zone, even one on your monster's path. A second battle card in a zone destroys the older one (11.5), so it throws away the card you just played. Any deck.",
  from: "#621",
  status: "built",
});
