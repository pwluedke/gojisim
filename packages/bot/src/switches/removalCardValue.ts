import { defineSwitch } from "./define";

/** #501 gap 3 (Paul, Dec 11): what a card drawn or discarded is worth in card rule 35's threat if left (5,000, like a rage); 0 leaves cards out. */
export default defineSwitch({
  name: "removalCardValue",
  default: 5000,
  group: "search",
  what: "Card rule 35's threat if left, its last term (#501 gap 3, Paul's Nov 20 design; Paul set the value Dec 11): each card a removal target's effects would draw its owner, net of their own discards (a draw-then-discard counts 0), and each card they'd make you discard, is worth this much counter power. The default is 5,000, the same as a rage. 0 leaves cards out. Only effects that come again count, not [enter]. Needs `removalPrice` and `removalThreatIfLeft` on.",
  defaultNote: "5000 counter power per card (0 is off)",
  from: "#501",
  status: "built",
});
