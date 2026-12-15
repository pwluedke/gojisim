import { defineSwitch } from "./define";

/** R-85 (#665; Paul, Dec 14): 1 (the default) stacks a monster card that can be stacked instead of discarding it for rage; 0 lets the search choose. */
export default defineSwitch({
  name: "stackFirst",
  default: 1,
  group: "search",
  what: "Play rule 3, stack first: a monster card you can play on top of your monster now isn't discarded for rage, because stacking gives the same +1 rage (8.5.1.1, against 8.4.1) and keeps the card's rank and abilities in play. That holds even when the rage stops the opponent's counter. A deck with GAM EBP01-073 is left out (it wants monster cards in its discard pile). From two Bad Bot! reports (Level 100 Ghidorat discarding King Ghidorah (1991) and Thousand-Year Dragon King Ghidorah).",
  from: "#665",
  status: "built",
});
