import { defineSwitch } from "./define";

/** #682 (misplay study 2's pass spots; decision 809): 1 (the default) lets the search set aside the Wrangler plan's hold on Godzilla (2001) (kept out of rage while their GAM can reset rage) when it values the argued-against move clearly higher; 0 off. */
export default defineSwitch({
  name: "passOverrideHold2001",
  default: 1,
  group: "search",
  what: "After the search: if the bot's pick sits on a move the Wrangler plan's hold on Godzilla (2001) (kept out of rage while their GAM can reset rage) argued against, and that move's search value beats the pick's by 0.10 or more with 30 visits or more, the bot plays it instead. The plan's head start for the other moves stays (the Wrangler plan needs it, #681). From the misplay study 2 (g13-vs-g14/game-11 --at 93: pass -0.67 vs the 2001's rage discard -0.51).",
  from: "#682",
  status: "built",
});
