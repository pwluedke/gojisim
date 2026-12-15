import { defineSwitch } from "./define";

/** #503a (Paul, Dec 15; every-deck rule from the Wrangler, Monster X and Red Fest plans): 1 (the default) plays a push strategy only into this turn's counter; 0 leaves it to the search. */
export default defineSwitch({
  name: "pushCounterOnly",
  default: 1,
  group: "search",
  what: "Card rule 42, push only when the counter comes the same turn (every deck): a push strategy (from the card data: placed in a strategy zone, it moves the opponent's monster, as Godzilla Landing EBP01-030 or The Slithering Disaster EBP04-078) is favored when, played out, this turn's counter follows (made at once, or a way to it left this turn), and argued against when it doesn't (the other moves get a head start). Both are leans, not removals. With their monster in zone 8 a push can't move it, so it doesn't apply. Generalizes card rule 34 (Landing only) and the Monster X plan's Landing rule (#334).",
  from: "#503",
  status: "built",
});
