import { defineSwitch } from "./define";

/** R-89 (#672; a tester, Dec 15): 1 (the default) leans against a column-clearing strategy (Heat Ray) while this turn's invasion can't win; 0 leaves it to the search. */
export default defineSwitch({
  name: "heatRayHold",
  default: 1,
  group: "search",
  what: "Play rule 8: a strategy card that only destroys the opponent's battle cards in your monster's column (Heat Ray ESD01-016) gets a prior penalty (a lean against, not a removal) while this turn's invasion can't win (your monster's zone plus the best invasion icon in your hand doesn't pass zone 8). The path it clears is blocked again by one battle card in their zone 8 next turn. From a tester's Bad Bot! report (Level 100 Ghidorat, Heat Ray toward an invasion from zone 7) and the misplay study's Heat Ray spots.",
  from: "#672",
  status: "built",
});
