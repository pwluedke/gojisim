import { defineSwitch } from "./define";

/** Bot-learning 4B (Paul, Dec 19; Monarch, Dec 20): the learned move prior's scale; 0 (the default) is off. */
export default defineSwitch({
  name: "learnedPriors",
  default: 0,
  group: "search",
  what: "The learned move prior (bot-learning item 4B): a newly expanded move's starting value gets a lift of this scale times its learned score minus the mean score of the moves open there (capped at 0.3). The scores come from a small linear model fit on 5,000 deep-search labels (20,000 searches each), card-free: its features are move type, card type and rank, zones and public context (phase, turn, rages, hand size, monster zones), with no card numbers or ability ids, so the weights don't show which cards were in the training decks. 0 is off.",
  from: "Bot-learning item 4B, Dec 20",
  status: "built",
});
