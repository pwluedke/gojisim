import { defineSwitch } from "./define";

/** Card rule 7 with rage (#621, R-79): 1 (the default) keeps a spare monster card's rage discard while rule 7 forces its ways; 0 removes it as before. */
export default defineSwitch({
  name: "rule7Rage",
  default: 1,
  group: "cardRules",
  option: "rule7Rage",
  what: "Card rule 7 doesn't remove discarding a spare monster card for rage (one play rule 2 doesn't keep in hand) while it forces a way to the counter or the zone 8 block: the extra threat (+5,000 per rage, 3.4.5) can matter more than the invasion it would otherwise force. The search still chooses. Any deck.",
  from: "#621",
  status: "built",
});
