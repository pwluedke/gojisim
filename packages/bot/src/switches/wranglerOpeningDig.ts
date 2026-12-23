import { defineSwitch } from "./define";

/** #788 (R-112): 1 (the default) rages every monster card away on the Wrangler's first turn with no battle card to play; 0 off. */
export default defineSwitch({
  name: "wranglerOpeningDig",
  default: 1,
  group: "wrangler",
  option: "openingDig",
  what: "On the Wrangler's first turn (turn 1 or 2), with no battle card it can play, every monster card in hand goes to rage, Godzilla (2004) included: rage discards are freed from play rule 2, card rule 14 and plan v2.3's keep of Godzilla (2004), and the bot doesn't pass while a monster card can still be raged. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#788",
  // A tester's idea, on Paul's approval (R-112, Dec 22, decision 909): the check is recorded, not a gate.
  status: "built",
});
