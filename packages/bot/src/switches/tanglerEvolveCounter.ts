import { defineSwitch } from "./define";

/** #508: 1 (the default) takes the Evolution pick that makes this turn's counter; 0 off. */
export default defineSwitch({
  name: "tanglerEvolveCounter",
  default: 1,
  group: "tangler",
  option: "evolveCounter",
  what: "The Tangler plan's rule 8: when an Evolution picks the battle card to stack (12.6.2) and you don't yet have enough counter power to counter the opponent's monster, a pick that gives you that counter goes before one that doesn't, and before picking nothing. This needs the Tangler plan (`tanglerPlan`).",
  from: "#508",
  status: "built",
});
