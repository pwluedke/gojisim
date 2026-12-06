import { defineSwitch } from "./define";

/** Paul, Dec 6 (disagreement mining): 1 forces card rule 7's zone 8 block only when the opponent's invasion next turn can win; 0 (the default) whenever their monster is at zone 6 or further. */
export default defineSwitch({
  name: "rule7Lethal",
  default: 0,
  group: "cardRules",
  option: "rule7Lethal",
  what: "Card rule 7, only against a lethal invasion: the zone 8 block is forced only when the opponent's invasion next turn could win the game: their monster at zone 8, or closer to it than their best invasion icon (plus one zone when one of their cards can advance their monster by an effect). Otherwise the bot is free to make other plays. A way to make the counter still comes first.",
  from: "#478",
  status: "built",
});
