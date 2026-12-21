import { defineSwitch } from "./define";

/** Dec 20 (Monarch; decision 809): above 0, the plans apply at the bot's own decisions below the root too, once a node has been searched that many times; 0 (the default) at the root only. */
export default defineSwitch({
  name: "planRulesDeep",
  default: 0,
  group: "search",
  what: "The deck plans steer the bot's own decisions below the root too, not only the move being chosen: what a plan rules out is left out there, and what it argues against gets the same lean (`MX_PLAN_BIAS`). Each search node is judged once, after as many searches through it as this value: 1 is as soon as the search comes back to it, and a higher value judges only the nodes it visits often, which is faster. Without it, a move can look good because of later moves the plan would never make (at one Entangling Fear spot, the Tangler rule below the root changed the deep search's pick). The opponent's decisions and the play-outs are unchanged.",
  from: "Deep label follow-up, Dec 20",
  status: "built",
});
