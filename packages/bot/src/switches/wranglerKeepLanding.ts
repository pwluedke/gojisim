import { defineSwitch } from "./define";

/** #786 (R-110): 1 (the default) keeps the Wrangler from paying invasions with Godzilla Landing; 0 off. */
export default defineSwitch({
  name: "wranglerKeepLanding",
  default: 1,
  group: "wrangler",
  option: "keepLanding",
  what: "The Wrangler never pays an invasion with Godzilla Landing EBP01-030, against any deck, unless the invasion wins the game now. The Landing pushes the opponent's monster to zone 7, where the Godzilla King cards come online, so it's kept for that. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#786",
  status: "built",
});
