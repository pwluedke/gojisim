import { defineSwitch } from "./define";

/** R-90 (#673; a tester, Dec 15): 1 (the default) places battle cards by their job (play rule 9, prior leans); 0 leaves it to the search. */
export default defineSwitch({
  name: "placeByJob",
  default: 1,
  group: "search",
  what: "Play rule 9, battle cards placed by their job, as leans (never removals): a card with [revenge] (Dorat) is favored in a zone your own monster will crush it in (the zones an invasion this turn reaches, or the zone behind it that it steps back into when countered); any other battle card is leaned against there; against an invasion that can win next turn with your zone 8 blocked, a second column card (Mecha-King Ghidorah EBP02-068: they cannot invade) is favored in the other zone of their monster's column (your zone 3 behind zone 8), so a single-target removal can't open the way; and a battle card on top of one of yours that doesn't come back from the discard pile is leaned against (the overload destroys it, 11.5.1). From a tester's Bad Bot! reports (Level 100 Ghidorat, turns 10 and 14).",
  from: "#673",
  status: "built",
});
