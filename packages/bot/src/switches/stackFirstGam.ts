import { defineSwitch } from "./define";

/** R-85 (#665; Paul, Dec 14): 1 (the default) applies stack first in GAM decks too; 0 brings back the GAM exception. */
export default defineSwitch({
  name: "stackFirstGam",
  default: 1,
  group: "search",
  what: "Stack first in a deck with GAM EBP01-073 too, as Paul's rule reads (\"stack first; discard for rage only monster cards that can't stack\"). Off, a GAM deck keeps discarding stackable monster cards for rage until its discard pile holds GAM's 8 monster cards (the King Ghidorah guide's early rage). Only matters while `stackFirst` is on. From Ian's turn 2 Bad Bot! report (Level 100 Ghidorat discarding a stackable King Ghidorah card).",
  from: "#665",
  status: "built",
});
