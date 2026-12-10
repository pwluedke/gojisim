import { defineSwitch } from "./define";

/** The Red Fest plan (`festPlan.ts`): 1 applies it, with `rules` on. Off by default until Dec 10: measured Nov 13 it wasn't a gain (paired seeds, the August list and the bots' Red Fest); on for tuning. */
export default defineSwitch({
  name: "festPlan",
  default: 1,
  group: "search",
  what: "The Red Fest plan (`festPlan.ts`), used together with the play rules (`rules`). It is off by default.",
  from: "#307",
  // On under shadow mode (Paul, Dec 10, decision 896): a group proposal from Slick's Red Fest guide review (#307),
  // turned on with its check reported, not blocking.
  status: "built",
});
