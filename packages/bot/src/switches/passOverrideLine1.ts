import { defineSwitch } from "./define";

/** #682 (misplay study 2's pass spots; decision 809): 1 (the default) lets the search set aside the Wrangler plan's Line 1 (it doesn't race: it argues against an invasion that doesn't win) when it values the argued-against move clearly higher; 0 off. */
export default defineSwitch({
  name: "passOverrideLine1",
  default: 1,
  group: "search",
  what: "After the search: if the bot's pick sits on a move the Wrangler plan's Line 1 (it doesn't race: it argues against an invasion that doesn't win) argued against, and that move's search value beats the pick's by 0.10 or more with 30 visits or more, the bot plays it instead. The plan's head start for the other moves stays (the Wrangler plan needs it, #681). From the misplay study 2 (g08-vs-g09/game-0 --at 116: pass -0.20 vs invade -0.02).",
  from: "#682",
  status: "built",
});
