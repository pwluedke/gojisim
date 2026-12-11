import { defineSwitch } from "./define";

/** Card rules 22 and 22b, narrowed (Paul, Dec 10): 1 (the default) keeps a strategy that one of your board cards uses from your strategy zones; 0 rules it out as before. */
export default defineSwitch({
  name: "targetFuel",
  default: 1,
  group: "cardRules",
  option: "targetFuel",
  what: "Card rules 22 and 22b don't rule out a strategy card that one of your cards on the board uses from your strategy zones (read from the card data: an ability that picks your strategy-area cards and would pick this one, like Multi-purpose Fighting System-3 EBP04-043 placing a strategy card with [invade-2] under itself at your counter phase). Its own abilities may change nothing; in the zone it still counts. Only works while 22 or 22b is on.",
  from: "#378",
  status: "built",
});
