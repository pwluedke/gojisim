import { defineSwitch } from "./define";

/** #838 (R-126): 1 (the default) spends a one-off strategy card and every monster card on the Wrangler's first turn with no battle card to play, over conserve rage; 0 off. */
export default defineSwitch({
  name: "wranglerDigSpend",
  default: 1,
  group: "wrangler",
  option: "digSpend",
  what: "The opening dig (`wranglerOpeningDig`, #788) run to the end: on the Wrangler's first turn (turn 1 or 2) with no battle card it can play, a one-off strategy card in hand (all its abilities one-shot, as Godzilla's Bite EPR-005) is freed to be spent, past card rules 22 and 22b, every rage discard is freed and passing waits. It runs after `wranglerConserveRage`, which in the mirror argued against the last rage discards and freed the pass, so the bot stopped with a monster card in hand (Ian's game, Dec 24: King of the Monsters, Bite and monster cards; Bite stayed and Fest Godzilla was kept). Needs `wranglerOpeningDig` on and version 2 of the Wrangler plan.",
  from: "#838",
  // A tester's idea, auto-approved (R-126, decision 909): the check is recorded, not a gate.
  status: "built",
});
