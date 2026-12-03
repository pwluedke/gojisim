import { defineSwitch } from "./define";

/** #516 (R-58): 1 (the default) values a zone 8 blocker by the opponent's real invasion threat; 0 at a flat 1. */
export default defineSwitch({
  name: "blockerThreat",
  default: 1,
  group: "search",
  what: "The Level 100 position score's blocker term (a battle card in your zone 8) is worth the opponent's real invasion threat instead of a flat 1: 1 when their monster is in zone 7 or 8 (any invasion next turn wins), from zone 6 1 with an invasion icon of 2 in hand and 0.5 without, 0.25 from zone 5, and nothing further back. The term's weight (0.4) is unchanged.",
  from: "#516",
  status: "built",
});
