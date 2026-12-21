import { defineSwitch } from "./define";

/** Card rule 49 (#753, R-95): 1 (the default) plays a strategy card before ending the turn when its monster loses the game without one; 0 off. */
export default defineSwitch({
  name: "strategyNeeded",
  default: 1,
  group: "search",
  what: "Card rule 49: when your monster loses you the game on the opponent's turn while your strategy zones are empty (Godzilla (1995) EBP03-013), don't end your turn with them empty while you can play a strategy card that stays there. No other rule holds that strategy card back. Any deck, wherever the card rules run (`cardRules`).",
  from: "#753",
  status: "built",
});
