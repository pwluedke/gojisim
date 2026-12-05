import { defineSwitch } from "./define";

/** #322: 1 (the default) frees the invasion that resets the opponent's rage for Despair; 0 off. */
export default defineSwitch({
  name: "wranglerResetDespair",
  default: 1,
  group: "wrangler",
  option: "resetDespair",
  what: "The Wrangler plan's reset-then-Despair line (#322): with Despair EBP02-018 in hand and nothing it can hit (the opponent's 3 rage protects their Kings), an invasion that makes Godzilla Against Mechagodzilla EBP01-073 lower their rage, after which Despair has a target no card rule removes, is freed from the plan's holds (measured by playing the invasion out). An invasion paid with Despair or Godzilla Against Mechagodzilla stays held.",
  from: "#322",
  status: "built",
});
