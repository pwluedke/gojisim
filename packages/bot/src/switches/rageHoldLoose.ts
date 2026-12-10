import { defineSwitch } from "./define";

/** Paul, Dec 6 (disagreement mining): 1 (the default since Dec 10) lets play rule 2's held cards go to rage while your rage is under 2; 0 holds them as before. */
export default defineSwitch({
  name: "rageHoldLoose",
  default: 1,
  group: "search",
  what: "Play rule 2, looser for rage: while your rage is under 2, a monster card play rule 2 holds (for its ability or its rank) can still be discarded for rage. Testers rage much more freely than the bot; measured Dec 6 (#588), switch on vs off: position 103 vs 97 of 120, guard 111 vs 100 of 168, Wrangler 145 vs 136 of 228 (first read the wrong way round as a loss); on since Dec 10 (Paul).",
  from: "#478",
  status: "kept",
});
