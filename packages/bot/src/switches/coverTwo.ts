import { defineSwitch } from "./define";

/** Card rule 1 (#755): 1 plays a monster that loses the game without a strategy card only with two to cover it; 0 (the default) asks for one. */
export default defineSwitch({
  name: "coverTwo",
  default: 0,
  group: "cardRules",
  option: "coverTwo",
  what: "Card rule 1 asks for two strategy cards, not one: a monster that loses you the game on the opponent's turn while your strategy zones are empty (Godzilla (1995) EBP03-013) is played only when two strategy cards are in play or can be played this turn, since the opponent can destroy one. Card rule 49 (`strategyNeeded`) then puts them down. Off until its check passes (decision 809).",
  from: "#755",
  status: "built",
});
