import { defineSwitch } from "./define";

/** #789 (R-113): 1 (the default) pays rage in the Wrangler mirror only when it buys a result this turn; 0 off. */
export default defineSwitch({
  name: "wranglerConserveRage",
  default: 1,
  group: "wrangler",
  option: "conserveRage",
  what: "Commit or conserve, for rage, in the Wrangler mirror only: with no counter made or in reach, rage is paid only when this turn's total buys a result (3 rage with a King on the board or in hand, 2 with Despair and a battle card of theirs to hit, or a threat over their counter power). In reach: every rage discard is freed, Godzilla (2004) too, and the bot doesn't pass until it's bought. Out of reach: rage discards are removed and the cards kept. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#789",
  // A tester's idea, on Paul's approval (R-113, Dec 22, decision 909): the check is recorded, not a gate.
  status: "built",
});
