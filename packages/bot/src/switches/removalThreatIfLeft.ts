import { defineSwitch } from "./define";

/** #501 (Paul, Nov 20): 1 (the default) scores a removal target by the larger of its counter power now and its threat if left; 0 by now only. */
export default defineSwitch({
  name: "removalThreatIfLeft",
  default: 1,
  group: "search",
  what: "Card rule 35's threat if left (Paul, Nov 20, from BFW182): a removal target scores the larger of its counter power now and what it's worth if left: its next form (the highest counter power its [evolution] can bring from their hand or deck), +total counter power it turns on (a strategy card such as Godzilla vs. Destoroyah that needs a battle card with its trait, when it's their only one), and the rage its effects take from you (5,000 per rage). The opponent's hidden cards are the bot's guess, never their real order. Needs `removalPrice` on.",
  from: "#501",
  status: "built",
});
