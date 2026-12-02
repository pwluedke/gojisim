import { defineSwitch } from "./define";

/** #532: 1 (the default) keeps Godzilla (2001) out of rage discards while their GAM can still reset; 0 off. */
export default defineSwitch({
  name: "wranglerHold2001",
  default: 1,
  group: "wrangler",
  option: "hold2001",
  what: "The Wrangler plan's hold on Godzilla (2001) EBP03-004: while the opponent's Godzilla Against Mechagodzilla can still reset your rage (one on their board with nothing under it, or copies of their list not yet seen), Godzilla (2001), the monster whose rage it can't reset, is steered away from being discarded for rage; with no other rage discard left, ending the turn is allowed. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#532",
  status: "built",
});
