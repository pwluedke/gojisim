import { defineSwitch } from "./define";

/** #807: 1 (the default) follows the counter way card rule 7 found earlier in the turn; 0 off. */
export default defineSwitch({
  name: "counterWayMemory",
  default: 1,
  group: "cardRules",
  option: "counterWayMemory",
  what: "Card rule 7 looks for a short way to get enough counter power to counter this turn, and forces its first play. With this on, it remembers the whole way it found, the bot's own answers to choices included, and at each later decision of the turn forces the way's next step, as long as the rest of the way still reaches the counter from the board as it is (re-played first; a way that no longer does is dropped). Before, each decision looked again from scratch within the look's budget, and a way found earlier could be past it (an invasion, a pick, two battle cards and a strategy after a forced Heat Ray, King Ghidorah Gravity Beam's field run, Dec 22).",
  from: "#807",
  status: "built",
});
