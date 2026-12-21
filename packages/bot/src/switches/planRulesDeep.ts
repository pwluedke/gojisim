import { defineSwitch } from "./define";

/** Dec 20 (Monarch; decision 809): 1 applies the plans at the bot's own decisions below the root too; 0 (the default) at the root only. */
export default defineSwitch({
  name: "planRulesDeep",
  default: 0,
  group: "search",
  what: "The deck plans steer the bot's own decisions below the root too, not only the move being chosen: what a plan rules out is left out there, and what it argues against gets the same lean (`MX_PLAN_BIAS`). Each search node is judged once, after `planRulesDeepVisits` searches through it. Without it, a move can look good because of later moves the plan would never make (at one Entangling Fear spot, the Tangler rule below the root changed the deep search's pick). The opponent's decisions and the play-outs are unchanged.",
  from: "Deep label follow-up, Dec 20",
  status: "built",
});
