import { defineSwitch } from "./define";

/** #819 (Paul's order, Dec 23): 1 (the default) never pays an invasion with Godzilla Landing; 0 lifts it. */
export default defineSwitch({
  name: "noLandingPay",
  default: 1,
  group: "search",
  what: "Paul's order (Dec 23, 14:24 CST): \"don't ever under any circumstance invade with godzilla landing until otherwise instructed\". The bot never discards Godzilla Landing EBP01-030 (any print) to pay for an invasion (8.6.1): every deck, level and bot (search, greedy, random, weighted). It's a hard filter on the legal actions before the card rules, the plans, card rules 7 and 36 and the search, and every lookahead reads the same filtered list, so nothing brings it back. With Landing the only payment, the bot doesn't invade. Paying with the deck's top card (`invadeFromDeck`) isn't a choice of card and stays. Set to 0 only when Paul lifts the order.",
  from: "#819",
  status: "built",
});
