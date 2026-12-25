import { defineSwitch } from "./define";

/** Monarch (Dec 24): 1 (the default) applies the Landing ban to the bot's own moves only; 0 to both seats in the search. */
export default defineSwitch({
  name: "landingOwnSeat",
  default: 1,
  group: "search",
  what: "Paul's order (`noLandingPay`, #819) is about the bot's own invasions: it never pays one with Godzilla Landing EBP01-030 unless the win is guaranteed. Before, the search's move lists filtered every player, so inside its search the bot assumed the opponent would never pay with Landing either, though a human still can. With this on, the opponent's moves in the search tree and rollouts keep their Landing-paid invasions; the bot's own stay filtered exactly as before, the guaranteed-win exception included.",
  from: "Monarch, Dec 24",
  status: "built",
});
