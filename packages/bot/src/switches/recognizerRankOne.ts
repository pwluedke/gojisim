import { defineSwitch } from "./define";

/** Paul, Dec 8 (recognizer measurement): 1 (the default, Paul Dec 9) lets the catalog's extra rank I monsters (`rankOneMore`) count; 0 reads only `rankOne`. */
export default defineSwitch({
  name: "recognizerRankOne",
  default: 1,
  group: "search",
  what: "The deck recognizer knows two more starting monsters: a Bungler deck can open with EBP04-016 and a Tangler deck with EBP03-018 (`rankOneMore` in `data/archetypes.json`). Without it, those openings count against the deck type, and the bot often reads them as a deck it doesn't know. Measured Dec 9 (#599): level on guard (90 vs 90), Wrangler and Tangler (both unchanged).",
  from: "#478",
  status: "built",
});
