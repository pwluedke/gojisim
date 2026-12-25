import { defineSwitch } from "./define";

/** #811: 1 (the default) makes King Ghidorah (2026)'s search lower 23dorah's rank when their monster races toward zones 7 and 8; 0 off. */
export default defineSwitch({
  name: "kg2026SearchCount",
  default: 1,
  group: "cardRules",
  what: "Card rule 56: when their monster is in your zone 5 or beyond (racing toward 7 and 8) and Mecha-King Ghidorah (EBP02-068 or EBP05-049) is in your hand or deck, King Ghidorah (2026) EBP05-014's [enter] search takes a non-rank-23 King Ghidorah card: the answers that don't lower 23dorah's rank (a rank 23 card, or finding nothing) are removed while one that does is there. 23dorah is 2 ranks cheaper per such card in the discard pile (8.2.1), so it reaches rank 7 for a zone 8 blocker or the column lock (4.4.5.4) sooner.",
  from: "#811",
  status: "built",
});
