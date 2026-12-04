import { defineSwitch } from "./define";

/** #568: 1 (the default) measures the Evolution answers before arguing against Yes; 0 off. */
export default defineSwitch({
  name: "mxEvolutionMeasured",
  default: 1,
  group: "mxPlan",
  option: "evolutionMeasured",
  what: "The Monster X plan's Evolution rule (rule 11), measured (#568): it plays both answers to a Monster X EBP04-047 Evolution out and argues against Yes only when Yes lowers your threat or your counter power. Without it, Yes is argued against whenever the evolving card is your only blue battle card or has more counter power than Kaizer Ghidorah EBP04-068, even when the evolution costs nothing (your monster's threat doesn't count your board's colors) and its rank cut makes strategy cards playable. This needs version 2 of the Monster X plan (`mxPlan` set to 2).",
  from: "#568",
  status: "built",
});
