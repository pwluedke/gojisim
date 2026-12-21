import { defineSwitch } from "./define";

/** Card rule 50 (R-99 #761; a tester, Dec 21): 1 (the default) leans important battle cards out of the column their removal can hit next turn; 0 off. */
export default defineSwitch({
  name: "safeColumn",
  default: 1,
  group: "search",
  what: "Card rule 50: an important battle card (rank 6 or higher, 7,000 counter power or more, or the last copy a payoff card needs) is leaned out of a column the opponent's removal can hit by the end of their next turn, while the same card can go into an empty zone out of reach and off your own monster's path. A lean, never a removal. Known removal weighs twice as much as possible removal: known is a monster of theirs that destroys battle cards in its column, now or arriving off the bot's own counter (Godzilla (2023) EBP01-010; with their monster deck hidden, a red Godzilla at rank III counts); possible is a strategy card like Heat Ray in a hidden hand. Left alone: a zone 8 block when their invasion can win next turn, a card that works in their monster's column (Mecha-King Ghidorah EBP02-068) or is boosted in that zone, and cards that come back or have [revenge]. Any deck.",
  from: "#761",
  // A tester's idea, on Paul's approval (R-99, Dec 21, decision 909): the check is recorded, not a gate.
  status: "built",
});
