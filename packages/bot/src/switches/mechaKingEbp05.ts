import { defineSwitch } from "./define";

/** #818: 1 (the default) counts Mecha-King Ghidorah EBP05-049 with EBP02-068 in card rule 18 and Engineered Future's targets; 0 off. */
export default defineSwitch({
  name: "mechaKingEbp05",
  default: 1,
  group: "cardRules",
  option: "mechaKingEbp05",
  what: "Mecha-King Ghidorah's EBP05 print, EBP05-049, has EBP02-068's play rule (rank reduced by 2 for each non-rank 23 King Ghidorah card in your discard pile, 8.2.1) and is also rank 23. With this on, it counts as EBP02-068 does in card rule 18 (a mode that mills your own deck waits while one making the opponent discard could get a Mecha-King Ghidorah played this turn) and among the cards Engineered Future ESD05-005 is worth playing for. The column-lock spots stay EBP02-068 only (EBP05-049 has no \"they cannot invade\").",
  from: "#818",
  status: "built",
});
