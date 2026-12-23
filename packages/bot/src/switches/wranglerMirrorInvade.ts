import { defineSwitch } from "./define";

/** #787 (R-111): 1 (the default) keeps the Wrangler from invading for no gain in the Wrangler mirror; 0 off. */
export default defineSwitch({
  name: "wranglerMirrorInvade",
  default: 1,
  group: "wrangler",
  option: "mirrorInvade",
  what: "In the Wrangler mirror only, the Wrangler doesn't invade unless the invasion wins the game now or is a way to this turn's counter: every invasion up gives the opponent a free window to play battle cards and bring their Godzilla King cards online first. Rage discards, plays and passing stay. In the mirror it also turns off `wranglerCounteredAnyway`'s freeing of invasions (#457); against other decks nothing changes. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#787",
  // A tester's idea, on Paul's approval (R-111, Dec 22, decision 909): the check is recorded, not a gate.
  status: "built",
});
