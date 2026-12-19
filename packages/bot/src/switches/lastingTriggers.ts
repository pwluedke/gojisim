import { defineSwitch } from "./define";

/** Set 5 play check (Dec 18): 1 (the default) lets card rule 22b keep a strategy whose triggers fire later. */
export default defineSwitch({
  name: "lastingTriggers",
  default: 1,
  group: "cardRules",
  option: "lastingTriggers",
  what: "Card rule 22b (a one-shot strategy whose activation changes nothing now) no longer counts a strategy card as one-shot when it has a triggered ability that fires later, not on being placed: at a phase, when a card is played, when rage changes, when it leaves its strategy zone. Its activation can change nothing now and still matter later. Crystal Prison EBP05-058 (its end-phase take and its replay when it leaves) was never searched; so were 10 others (Ginza Annihilated ESD01-013, Spiral Heat Ray EBP04-075, the Base cards with phase triggers, Pulse of Destruction EBP05-053, Relentless Menace EBP05-059 and more).",
  from: "Set 5 play check, Dec 18 (Monarch)",
  status: "built",
});
