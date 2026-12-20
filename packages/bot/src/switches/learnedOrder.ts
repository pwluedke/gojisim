import { defineSwitch } from "./define";

/** Bot-learning 4B, option b (Monarch, Dec 20): 1 (the default) orders expansions by the learned prior; 0 off. */
export default defineSwitch({
  name: "learnedOrder",
  default: 1,
  group: "search",
  what: "The learned move prior picks which untried move a search node expands first: its best-scored one, instead of a random one. It changes no values, only where a node's first visits go. Same card-free weights as `learnedPriors`.",
  from: "Bot-learning item 4B, Dec 20",
  status: "built",
});
