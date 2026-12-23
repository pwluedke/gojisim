import { defineSwitch } from "./define";

/** #790 (R-114): 1 (the default) keeps battle cards off the zone a Landing push adds to your monster's path in the Wrangler mirror; 0 off. */
export default defineSwitch({
  name: "mirrorPushPath",
  default: 1,
  group: "cardRules",
  option: "mirrorPushPath",
  what: "Card rule 54: in the Wrangler mirror (their monster in play all red Godzilla), the opponent's Godzilla Landing advances your monster on their turn too, so the zone right after card rule 21's two (three zones ahead of your monster) gets crushed (11.3) before it does much. A battle card isn't played there while it can go into an empty zone off that longer path. [revenge] cards are the exception.",
  from: "#790",
  // A tester's idea, on Paul's approval (R-114, Dec 22, decision 909): the check is recorded, not a gate.
  status: "built",
});
