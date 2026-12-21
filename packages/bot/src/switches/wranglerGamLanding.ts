import { defineSwitch } from "./define";

/** #424 (R-98): 1 (the default) keeps GAM out of the column a rank IV EBP01-010 lands in; 0 off. */
export default defineSwitch({
  name: "wranglerGamLanding",
  default: 1,
  group: "wrangler",
  option: "gamLanding",
  what: "The Wrangler keeps Godzilla Against Mechagodzilla EBP01-073 out of the column a Godzilla (2023) EBP01-010 will land in: when the bot's own counter this turn takes the opponent from rank III to that rank IV monster, which destroys battle cards in its column, GAM goes into another open zone when there is one. Their monster deck is hidden, so any red Godzilla at rank III counts, unless their decklist is known. The pushes the bot can still play this turn count (Godzilla Landing, Godzilla (2004)), since each may move that monster first. It adds to `wranglerSafeZone`, which covers only the column their monster is in now. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#424",
  // A tester's idea, on Paul's approval (R-98, Dec 21, decision 909): the check is recorded, not a gate.
  status: "built",
});
