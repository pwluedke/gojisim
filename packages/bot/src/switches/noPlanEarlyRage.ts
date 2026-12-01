import { defineSwitch } from "./define";

/** #534: 1 (the default) lifts card rule 14's early rage hold for a deck with no plan; 0 off. */
export default defineSwitch({
  name: "noPlanEarlyRage",
  default: 1,
  group: "cardRules",
  option: "noPlanEarlyRage",
  what: "Card rule 14 holds rage discards on turns 1 and 2 unless the rage is needed. With this on, a deck the bot has no plan for (such as the starter decks) may discard for rage from turn 1, so its monster's higher threat keeps it out of an easy counter.",
  from: "#534",
  status: "built",
});
