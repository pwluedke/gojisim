import { defineSwitch } from "./define";

/** #682 (misplay study 2's pass spots; decision 809): 1 (the default) lets the search set aside the no-plan play's rule 2 (an invasion that doesn't win waits) when it values the argued-against move clearly higher; 0 off. */
export default defineSwitch({
  name: "passOverrideNoPlan",
  default: 1,
  group: "search",
  what: "After the search: if the bot's pick sits on a move the no-plan play's rule 2 (an invasion that doesn't win waits) argued against, and that move's search value beats the pick's by 0.10 or more with 30 visits or more, the bot plays it instead. The plan's head start for the other moves stays (the Wrangler plan needs it, #681). From the misplay study 2 (4 no-plan spots, e.g. g12-vs-g13/game-8 --at 17: pass -0.23 vs invade -0.03).",
  from: "#682",
  status: "built",
});
