import { defineSwitch } from "./define";

/** Dec 20 (decision 809): the searches through a node before `planRulesDeep` judges it; 1 is as soon as the search comes back to it. */
export default defineSwitch({
  name: "planRulesDeepVisits",
  default: 30,
  group: "search",
  what: "With `planRulesDeep` on: how many searches a node below the root needs before the plans judge it. 1 judges every node the search comes back to, which cost about 80% more time per move on 13 Hard decisions; 30 cost about none.",
  from: "Speed of `planRulesDeep`, Dec 20",
  status: "built",
});
