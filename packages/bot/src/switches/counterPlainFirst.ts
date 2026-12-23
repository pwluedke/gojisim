import { defineSwitch } from "./define";

/** #782 (R-107): 1 (the default) takes a way to the counter without an invasion before one with it; 0 off. */
export default defineSwitch({
  name: "counterPlainFirst",
  default: 1,
  group: "cardRules",
  option: "counterPlainFirst",
  what: "Card rules 7, 9 and 20 look for a short way to get enough counter power to counter the opponent's monster this turn, and with `counterInvadeFirst` an invasion can be a step. With this on, a way made of plays alone is looked for first, and an invasion counts only when there's none. Before, the plays' look spent its budget on invasion branches while each invasion got a budget of its own, so an invasion that gained nothing (paid with a card worth keeping) could be the only way found, and rule 7 forced it (a tester's Monster X game, Dec 22).",
  from: "#782",
  status: "built",
});
