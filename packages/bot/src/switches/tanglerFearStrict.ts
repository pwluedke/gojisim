import { defineSwitch } from "./define";

/** Dec 20 (Monarch; decision 809): 1 (the default) makes the Tangler plan's "no passing before Entangling Fear" a removal; 0 keeps it a lean. */
export default defineSwitch({
  name: "tanglerFearStrict",
  default: 1,
  group: "search",
  what: "The Tangler plan's rule 1 says not to end the turn before Entangling Fear EBP04-081 when one can be played and none is in force. As a lean, the search still passed on some seeds (4 of 9 at a card-stats spot; 9 passes in about 416 games with a Tangler seat). With this on, that pass is ruled out instead (only while another move is left). Needs the Tangler plan (`tanglerPlan`) and its rule 1 (`tanglerFear`).",
  from: "Card-stats follow-up, Dec 20",
  status: "built",
});
