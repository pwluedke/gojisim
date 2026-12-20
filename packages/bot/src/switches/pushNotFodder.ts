import { defineSwitch } from "./define";

/** R-91, #733 (auto-approved bot fix, Dec 19): 1 (the default) keeps push strategies out of invasion costs; 0 off. */
export default defineSwitch({
  name: "pushNotFodder",
  default: 1,
  group: "search",
  what: "Card rule 48, a push strategy isn't invasion fodder (every deck): a push strategy (placed in a strategy zone, it moves the opponent's monster, as Godzilla Landing EBP01-030 or The Slithering Disaster EBP04-078, read from the card data) isn't paid for an invasion while another card can pay, unless that invasion wins now. The invasion itself stays; only that payment goes. From a tester's report on Level 100 Wrangler (#733).",
  from: "#733",
  status: "built",
});
