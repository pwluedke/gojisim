import { defineSwitch } from "./define";

/** #501 gap 1 (Paul, Nov 20): 1 (the default) scores every target a removal card can pick and steers to the best; 0 scores its first option. */
export default defineSwitch({
  name: "removalRank",
  default: 1,
  group: "search",
  what: "Card rule 35's target ranking (#501 gap 1, Paul's Nov 20 design from a talk with BFW182): a removal card's target score is its best target's, every target it can pick scored (at most 24 ways through its picks), not the first option's. It's spent only when that best score meets the price. At the removal's own pick, the targets that score highest are favored. Needs `removalPrice` on.",
  from: "#501",
  status: "built",
});
