import { defineSwitch } from "./define";

/** #851 (R-131): 1 (the default) stacks for the biggest threat when a counter now would lose the game; 0 off. */
export default defineSwitch({
  name: "wranglerLastStand",
  default: 1,
  group: "wrangler",
  option: "lastStand",
  what: "When the bot has no next monster (a counter against it now loses the game, 5.15.1.2.1), it puts the biggest threat it can in front of the opponent: if playing a monster card from hand on top of its monster (8.5.1) and then raging the rest (3.4.5) gives more threat than raging everything, judged with its own deck hidden (an enter ability that reveals the deck's top cards counts nothing), that stack is freed, and raging and passing wait until it's made. With no stack better, or once it's made, every rage discard is freed and passing waits while one is left. This overrides the Wrangler plan's rage-first rules (King protection, v2.3), which save rage for a later turn the bot won't get if it's countered. Needs version 2 of the Wrangler plan.",
  from: "#851",
  // A tester's idea, auto-approved (R-131, decision 909): the check is recorded, not a gate.
  status: "built",
});
