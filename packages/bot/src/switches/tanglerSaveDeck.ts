import { defineSwitch } from "./define";

/** #483: 1 (the default) holds the last Destoroyah copy only when none is left in the deck; 0 off. */
export default defineSwitch({
  name: "tanglerSaveDeck",
  default: 1,
  group: "tangler",
  option: "saveDeck",
  what: "The Tangler plan's rule 6a with the deck counted (#483, Ian): it keeps a rank 4 or 6 Destoroyah copy (EBP01-049, EBP01-054) in hand only when it's the last one you can still get. The copies still to come are your decklist's count minus every copy you've seen (hand, field, discard pile, under your monster); you know your deck's contents, never its order. A copy with more still in the deck is fuel for the cycle, not a reserve. This needs the Tangler plan's rule 6 (`tanglerSave`).",
  from: "#483",
  status: "built",
});
