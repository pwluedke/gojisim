import { defineSwitch } from "./define";

/** #682 (misplay study 2's pass spots; decision 809): 0 (the default since Dec 18: its guard and Wrangler set read +1 each, too thin to call; Monarch) is off; 1 lets the search set aside the Wrangler plan's hold on Godzilla (2001) (kept out of rage while their GAM can reset rage) when it values the argued-against move clearly higher */
export default defineSwitch({
  name: "passOverrideHold2001",
  default: 0,
  group: "search",
  what: "After the search: if the bot's pick sits on a move the Wrangler plan's hold on Godzilla (2001) (kept out of rage while their GAM can reset rage) argued against, and that move's search value beats the pick's by 0.10 or more with 30 visits or more, the bot plays it instead. The plan's head start for the other moves stays (the Wrangler plan needs it, #681). From the misplay study 2 (g13-vs-g14/game-11 --at 93: pass -0.67 vs the 2001's rage discard -0.51).",
  from: "#682",
  status: "measured",
});
