import { defineSwitch } from "./define";

/** #833 (R-125): 1 (the default) orders the counter looks' first plays by the power they leave, and rule 36 takes the shortest way; 0 off. */
export default defineSwitch({
  name: "counterGainOrder",
  default: 1,
  group: "cardRules",
  option: "counterGainOrder",
  what: "Card rule 7's two-play look (`counterShortFirst`) and card rule 36 (the final counter, which wins the game when their monster deck is empty) try the first plays in order of the counter power each leaves, most first, and rule 36 looks for the shortest way first (one play, two, … up to nine), keeping every first play of that length. Before, both went down the move list in order: with a wide hand (cards × zones × payments), the two-play look's budget ran out before the right zones came up, and rule 36 took the first move in the list that reached the counter at all, a play into zone 1 on top of the last one. A tester's Monster X game (Dec 24) buried five battle cards in zone 1 that way, never made the 60,000 counter, and lost next turn.",
  from: "#833",
  status: "built",
});
