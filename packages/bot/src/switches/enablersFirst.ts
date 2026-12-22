import { defineSwitch } from "./define";

/** Card rule 51 (R-104, #767): 1 (the default) plays the battle cards before Godzilla vs. Megaguirus's wipe; 0 off. */
export default defineSwitch({
  name: "enablersFirst",
  default: 1,
  group: "cardRules",
  option: "enablersFirst",
  what: "Card rule 51, play the enablers before the payoff: a strategy card whose stronger mode needs N or more of your battle cards in your zones (Godzilla vs. Megaguirus EBP01-064: 4, then a zone and its neighbours are wiped) waits while you have fewer than N and the battle cards in your hand can bring you to N this turn (different cards, each into an empty zone). The battle cards go down first and the card comes after, on its stronger mode; a second copy waits the same way. Card rule 7 stands down while it holds. Any deck.",
  from: "#767",
  // A tester's idea, auto-approved as a bot-only Bad Bot! fix (R-104, Dec 22, decision 909): the check is recorded, not a gate.
  status: "built",
});
