import { defineSwitch } from "./define";

/** R-86 (#669; Ian, Dec 15): 1 (the default) stops card rule 20 forcing counter power against a deck whose rank IV clears the field, unless their invasion next turn can win; 0 is the old rule 20. */
export default defineSwitch({
  name: "kgCounterHold",
  default: 1,
  group: "cardRules",
  option: "kgCounterHold",
  what: "Card rule 20 holds back against a deck with Thousand-Year Dragon King Ghidorah EBP03-029: the bot isn't forced to build enough counter power to counter the opponent's monster unless their invasion next turn could win the game. Counter power on the board early lets them choose when they are countered up a rank, and their rank IV clears the field. The search still may build it. From a tester's Bad Bot! report (Level 100 Ghidorat, Desghidorah to zone 1 on turn 4).",
  from: "#669",
  status: "built",
});
