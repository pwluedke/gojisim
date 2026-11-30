import { defineSwitch } from "./define";

/** #508, #510: 1 (the default) takes the Evolution pick that keeps this turn's counter in reach; 0 off. */
export default defineSwitch({
  name: "tanglerEvolveCounter",
  default: 1,
  group: "tangler",
  option: "evolveCounter",
  what: "The Tangler plan's rule 8: when an Evolution picks the battle card to stack (12.6.2) and you don't yet have enough counter power to counter the opponent's monster, a pick from which you can still get that counter this turn (at once, or with a few more picks and plays) goes before one from which you can't, and before picking nothing. This needs the Tangler plan (`tanglerPlan`).",
  from: "#508",
  status: "built",
});
