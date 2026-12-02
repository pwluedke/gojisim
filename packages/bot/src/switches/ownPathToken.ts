import { defineSwitch } from "./define";

/** Card rule 21b (#392, narrowed Dec 1): 1 (the default) keeps your own tokens out of this turn's invasion's reach; 0 is off. */
export default defineSwitch({
  name: "ownPathToken",
  default: 1,
  group: "cardRules",
  option: "ownPathToken",
  what: "Card rule 21b (narrowed, Paul, Dec 1): when you choose the zone for one of your own tokens (a SpaceGodzilla Crystal) on your turn before you invade, don't put it where this turn's invasion would crush it (your monster's next N zones, N the largest invasion icon in your hand) while a zone outside them is offered. Otherwise the search places it.",
  from: "#392",
  status: "built",
});
