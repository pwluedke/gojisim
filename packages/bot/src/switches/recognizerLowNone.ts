import { defineSwitch } from "./define";

/** Paul, Dec 8 (recognizer measurement): 1 starts "none of these" at 0.1 instead of 0.3; 0 (the default) keeps 0.3. */
export default defineSwitch({
  name: "recognizerLowNone",
  default: 0,
  group: "search",
  what: "The deck recognizer leans less on \"a deck it doesn't know\": that guess starts at weight 0.1 instead of 0.3, since only about 4% of the testers' decks were outside its list of known deck types. Known decks are recognized sooner, mostly in the first turns. Measured Dec 8 (#598): guard 97 vs 104 of 168 for off, so it stays off.",
  from: "#478",
  status: "measured",
});
