import { defineSwitch } from "./define";

/** Card rule 57 (#850, R-130): 1 (the default) lets a destroy, or an invasion that lines one up, go before card rule 7's way to the counter when the counter still holds after it; 0 leaves rule 7 as before. */
export default defineSwitch({
  name: "removeMoveRemove",
  default: 1,
  group: "cardRules",
  option: "removeMoveRemove",
  what: "A tester's idea, auto-approved (R-130, decision 909). While a way to the counter is open this turn, a strategy card that destroys an opponent's battle card goes first when, played out on the engine, the counter is still reachable after it; with no such destroy, an invasion that lines one up (its column then holds a card the strategy destroys, 4.4.5.4) and still leaves the counter reachable after both. Every other move waits, and card rule 7 stands down for that decision. Remove, move, remove: in Ian's Wrangler mirror the bot Bit one King of the Monsters, invaded to zone 7 and Bit the second, and still made the counter. Any deck.",
  from: "#850",
  status: "built",
});
