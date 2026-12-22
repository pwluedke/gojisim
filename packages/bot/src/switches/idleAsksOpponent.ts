import { defineSwitch } from "./define";

/** Card-stats check (Dec 20, Monarch; decision 809): 1 (the default) has card rule 22b follow the opponent's choices too before calling a strategy idle. */
export default defineSwitch({
  name: "idleAsksOpponent",
  default: 1,
  group: "cardRules",
  option: "idleAsksOpponent",
  what: "Card rule 22b (a one-shot strategy whose activation changes nothing) follows the effect through the opponent's choices as well as the bot's own: the activation is idle only if no way either player can answer changes the board. Before, a choice of the opponent's ended the search as \"no change\". Humanity's Crime and Punishment ESD03-008 has the opponent pick the battle card they keep before anything is destroyed, so 22b left it out even with 7 of their battle cards to destroy (found by the card-stats dead-rate check).",
  from: "Card-stats check, Dec 20",
  status: "built",
});
