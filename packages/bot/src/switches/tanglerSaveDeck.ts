import { defineSwitch } from "./define";

/** #483: 1 holds the last Destoroyah copy only when none is left in the deck; 0 (the default before Dec 10 since its check, -6 of 384) off. */
export default defineSwitch({
  name: "tanglerSaveDeck",
  default: 1,
  group: "tangler",
  option: "saveDeck",
  what: "The Tangler plan's rule 6a with the deck counted (#483, Ian): it keeps a rank 4 or 6 Destoroyah copy (EBP01-049, EBP01-054) in hand only when it's the last one you can still get. The copies still to come are your decklist's count minus every copy you've seen (hand, field, discard pile, under your monster); you know your deck's contents, never its order. A copy with more still in the deck is fuel for the cycle, not a reserve. This needs the Tangler plan's rule 6 (`tanglerSave`). Off by default since its paired check (Dec 5, same seeds, on vs off): guard 84 vs 88 of 168 and Tangler 119 vs 121 of 216, 203 vs 209 of 384 (-6), short of level.",
  from: "#483",
  // On under shadow mode (Paul, Dec 10, decision 896): a group proposal from Ian (#483, R-52),
  // turned on with its check reported, not blocking.
  status: "built",
});
