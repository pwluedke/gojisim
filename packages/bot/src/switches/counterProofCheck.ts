import { defineSwitch } from "./define";

/** #803: 1 (the default) makes the bot's counter check honor counter-proof monsters (E13); 0 reads power at least threat as a counter, as before. */
export default defineSwitch({
  name: "counterProofCheck",
  default: 1,
  group: "cardRules",
  option: "counterProofCheck",
  what: "The bot's counter check honors counter-proof monsters (E13): a counter the engine blocks at 7.4.3 isn't scored as made. Monster X EBP04-031 and EBP04-032 can't be countered while their opponent has 1 or fewer battle cards in their zones; EBP04-014 (30,000 or less), EBP01-038 at awakening 6 (50,000 or less) and EBP01-066 (40,000 or less) are counter-proof up to that power. Without it, the bot read 0 counter power against a 0-threat Monster X as a counter and played toward ways the engine blocks (59 times in the study deck's 40 Monster X games). Applies to every deck. From Mecha's trace of the field-run losses (Dec 23).",
  from: "#803",
  status: "built",
});
