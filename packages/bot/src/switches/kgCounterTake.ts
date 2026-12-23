import { defineSwitch } from "./define";

/** #798 (R-116): 1 (the default) limits `kgCounterHold` to turns 1 to 5; 0 holds all game. */
export default defineSwitch({
  name: "kgCounterTake",
  default: 1,
  group: "cardRules",
  option: "kgCounterTake",
  what: "Limits `kgCounterHold` to the early game: through turn 5 the bot still isn't forced to make the counter against a deck with Thousand-Year Dragon King Ghidorah EBP03-029, but from turn 6 on card rule 20 takes a way to the counter again, so it doesn't pass when a battle card in hand makes it. From a tester's Bad Bot! report (Level 100 ESD05 King Ghidorah Green, turn 8, a Dorat that made the counter).",
  from: "#798",
  // A tester's idea, on Paul's approval (R-116, Dec 23, decision 909): the check is recorded, not a gate.
  status: "built",
});
