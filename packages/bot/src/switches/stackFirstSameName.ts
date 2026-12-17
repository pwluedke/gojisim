import { defineSwitch } from "./define";

/** R-87 (#670; a tester, Dec 15): 1 exempts a same-name feeder (King Ghidorah (1965)) from stack first while another copy is in hand; 0 (the default, Paul decides) off. */
export default defineSwitch({
  name: "stackFirstSameName",
  default: 0,
  group: "search",
  what: "An exception to play rule 3's stack first: a monster card whose [enter] places the cards with its own name from your discard pile under itself (King Ghidorah (1965) EBP02-046: +3,000 threat for each one) may still be discarded for rage while another copy is in your hand, so the copy that enters later picks it up. Off by default: it conflicts with Paul's R-85 rule (stack first) and waits for his decision. From a tester's Bad Bot! report (Level 100 Ghidorat, turn 8).",
  from: "#670",
  status: "built",
});
