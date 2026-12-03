import { defineSwitch } from "./define";

/** #517 (R-59): 1 (the default) scales the score's counterEdge by the measured 29,000; 0 by the hand-picked 20,000. */
export default defineSwitch({
  name: "counterEdgeMeasured",
  default: 1,
  group: "search",
  what: "The Level 100 position score's counterEdge term (your counter power minus the opponent's threat) is divided by 29,000, measured from game records (the 90th percentile of a turn's swing in that margin, `pnpm counter-scale`), instead of the hand-picked 20,000. A margin of 29,000 reads as a full edge.",
  from: "#517",
  status: "built",
});
