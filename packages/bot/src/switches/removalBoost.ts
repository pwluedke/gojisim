import { defineSwitch } from "./define";

/** #622 (R-80): 1 (the default) also scores a removal target by the counter power it adds to its owner's other cards; 0 by its own counter power only. */
export default defineSwitch({
  name: "removalBoost",
  default: 1,
  group: "search",
  what: "Card rule 35's boost (#622, a tester's report): a removal target is worth the most of its own counter power, the drop in its owner's total counter power when it goes, and the counter power its abilities can add to their other cards (read from its data: City of Tokyo ESD01-010's two +5,000 bonuses to their zone 8 card). So removal goes to the card that adds the most counter power, even one printed with 0. Needs `removalPrice` on.",
  from: "#622",
  status: "built",
});
