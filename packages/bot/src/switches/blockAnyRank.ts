import { defineSwitch } from "./define";

/** #801: 1 (the default) lets card rule 7 block zone 8 with a lower rank card when card rule 11's rank 7 blocker can't be had and their invasion next turn can win; 0 finds no block then. */
export default defineSwitch({
  name: "blockAnyRank",
  default: 1,
  group: "cardRules",
  option: "blockAnyRank",
  what: "Card rule 7, the next best block: against a green opponent in zone 5 or beyond, card rule 11 asks for a rank 7 or higher zone 8 blocker (Godzilla vs. King Ghidorah EBP02-071 destroys a lower one). When none can be put there and the opponent's invasion next turn can win, a block of any rank is forced instead of none: it falls only to a Godzilla vs. King Ghidorah they may not have, while an open zone 8 loses to any invasion. Rule 7's forced block outranks card rule 17's zone 8 removal for a [revenge] card. From Mecha's study of the study deck's field-run losses (Dec 23).",
  from: "#801",
  status: "built",
});
