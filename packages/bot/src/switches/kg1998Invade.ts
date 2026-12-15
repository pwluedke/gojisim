import { defineSwitch } from "./define";

/** R-88 (#671; a tester, Dec 15), parked (Monarch, Dec 15: the bigger lean left the pick unchanged): 1 favors invading with King Ghidorah (1998) on your own turns 1-4; 0 (the default) leaves it to the search. */
export default defineSwitch({
  name: "kg1998Invade",
  default: 0,
  group: "search",
  what: "Play rule 7: on your own turns 1 to 4, an invasion paid with King Ghidorah (1998) EBP03-063 gets a prior bonus (a lean, not a forced play). From your discard pile it plays itself back whenever you play a monster card on your turn with your monster in zone 4 or beyond, so paying with it costs little; the search's play-outs rarely set that up and undervalue it. From a tester's Classroom Disagree and Bad Bot! reports (Level 100 Ghidorat passing or raging on turns 2-3 instead).",
  from: "#671",
  status: "built",
});
