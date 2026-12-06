import { defineSwitch } from "./define";

/** Paul, Dec 6 (disagreement mining): 1 lets play rule 2's held cards go to rage while your rage is under 2; 0 (the default) holds them as before. */
export default defineSwitch({
  name: "rageHoldLoose",
  default: 0,
  group: "search",
  what: "Play rule 2, looser for rage: while your rage is under 2, a monster card play rule 2 holds (for its ability or its rank) can still be discarded for rage. Testers rage much more freely than the bot; measured Dec 6 (#588): it lost every check (position 97 vs 103 of 120, guard 100 vs 111 of 168, Wrangler 136 vs 145 of 228), so it stays off.",
  from: "#478",
  status: "measured",
});
