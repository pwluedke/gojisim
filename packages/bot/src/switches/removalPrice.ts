import { defineSwitch } from "./define";

/** Card rule 35 (#501): 1 (the default) argues against a removal card spent below its price; 0 off. */
export default defineSwitch({
  name: "removalPrice",
  default: 1,
  group: "search",
  what: "Card rule 35: a removal card is spent only on a target worth its price. The target score is the counter power it destroys where it sits, +5,000 for a card in their zone 8 while your monster is in zone 6 or beyond (it blocks your invasion win), and half for a card that comes back from the discard pile. Below the price the search is steered away from it, but may still choose it; winning this turn, or making the counter while their monster can reach your zone 8, always allows it. Starts with the Heat Ray family (ESD01-016, EBP04-084, EPR-005, EBP03-072, PR-014) at 5,000.",
  from: "#501",
  status: "built",
});
