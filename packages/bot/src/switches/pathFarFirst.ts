import { defineSwitch } from "./define";

/** #784 (R-108): 1 (the default) keeps a battle card out of the zone right ahead of your monster when the next path zone is open; 0 off. */
export default defineSwitch({
  name: "pathFarFirst",
  default: 1,
  group: "cardRules",
  option: "pathFarFirst",
  what: "Card rule 53: when a battle card can only go onto your own monster's path (card rule 21 has no empty zone off it to offer), don't play it into the zone right ahead of your monster while the zone after that is open: your monster's advance at the end of this turn crushes a card there (11.3) after one counter phase, while the farther zone counts for the same counter and lasts a turn longer. [revenge] cards are the exception.",
  from: "#784",
  status: "built",
});
