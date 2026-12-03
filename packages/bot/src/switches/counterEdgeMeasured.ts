import { defineSwitch } from "./define";

/** #517 (R-59): 1 scales the score's counterEdge by the measured 16,000; 0 (the default since its checks: 29,000 read -9, 16,000 read -10) by 20,000. */
export default defineSwitch({
  name: "counterEdgeMeasured",
  default: 0,
  group: "search",
  what: "The Level 100 position score's counterEdge term (your counter power minus the opponent's threat) is divided by 16,000, measured from game records (the 90th percentile of that margin at each turn's start, `pnpm counter-scale`), instead of the hand-picked 20,000. A margin of 16,000 reads as a full edge.",
  from: "#517",
  status: "measured",
});
