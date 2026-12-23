import { defineSwitch } from "./define";

/** #804: 1 (the default) holds the bot's own answers to a pending choice to card rule 7's way to the counter; 0 as before (main-phase plays only). */
export default defineSwitch({
  name: "counterWayKeep",
  default: 1,
  group: "cardRules",
  option: "counterWayKeep",
  what: "Card rule 7 keeps its way to the counter through the turn's choices: while the bot's own choice is pending on its turn (an [invading] ability's order, an optional effect, a pick), only the answers after which this turn's counter can still be made stay, with the same look as rule 7's ways. Before, rule 7 looked at main-phase plays only, so an invasion it forced could be answered another way: in the study deck's field-run losses, a [revenge] effect's \"yes\" that the counter needed was answered \"no\" after an invasion paid with Operation Yahata. From Mecha's trace (Dec 23).",
  from: "#804",
  status: "built",
});
