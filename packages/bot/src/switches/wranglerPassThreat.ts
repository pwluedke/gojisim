import { defineSwitch } from "./define";

/** #839 (R-127): 1 (the default) raises the Wrangler's threat before passing past a one-card counter the opponent could make after a push; 0 off. */
export default defineSwitch({
  name: "wranglerPassThreat",
  default: 1,
  group: "wrangler",
  option: "passThreat",
  what: "In the Wrangler mirror, before passing with no counter made: the opponent can push the bot's monster up to 2 zones next turn (Godzilla Landing, Godzilla (2004)) and then play a battle card of rank up to that zone (8.2.1). If one such card's best counter power (its printed power plus its own bonuses, conditions taken as met: Godzilla (2023) ESC01-004 is 10,000 at 3 rage) meets the bot's threat, and the monster cards in hand can raise it past that as rage (3.4.5; rage lasts until the bot's next start phase, 7.2.4), every rage discard is freed and passing waits until the threat is past it. Runs after `wranglerConserveRage`. Needs version 2 of the Wrangler plan.",
  from: "#839",
  // A tester's idea, auto-approved (R-127, decision 909): the check is recorded, not a gate.
  status: "built",
});
