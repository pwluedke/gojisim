import { defineSwitch } from "./define";

/** #503b (Paul, Dec 15; every-deck rule from the SpaceG and Tangler plans): 1 (the default) keeps payoff cards out of costs; 0 off. */
export default defineSwitch({
  name: "keepPayoff",
  default: 1,
  group: "search",
  what: "Card rule 43, don't pay costs with your payoff card (every deck): a payoff card isn't paid for an invasion, discarded for rage, or picked for a discard cost while another card can pay, unless that invasion wins now. A payoff card is a counter-only strategy (its only effects add counter power, as God of Destruction's Counterattack EBP02-072 or Godzilla vs. Destoroyah EBP01-062), or the last copy you can still get of a card such a strategy in your decklist names in its condition, while that condition isn't met on your field (a Destoroyah battle card for Godzilla vs. Destoroyah). Generalizes the SpaceG plan's rules 5 and 7 and the Tangler plan's rule 6.",
  from: "#503",
  status: "built",
});
