import { defineSwitch } from "./define";

/** #682 (misplay study 2's pass spots; decision 809): 0 (the default since Dec 18: its Wrangler set read −9 of 228, past decision 809's −6; Monarch) is off; 1 lets the search set aside the Wrangler plan's Line 1 (it doesn't race: it argues against an invasion that doesn't win) when it values the argued-against move clearly higher */
export default defineSwitch({
  name: "passOverrideLine1",
  default: 0,
  group: "search",
  what: "After the search: if the bot's pick sits on a move the Wrangler plan's Line 1 (it doesn't race: it argues against an invasion that doesn't win) argued against, and that move's search value beats the pick's by 0.10 or more with 30 visits or more, the bot plays it instead. The plan's head start for the other moves stays (the Wrangler plan needs it, #681). From the misplay study 2 (g08-vs-g09/game-0 --at 116: pass -0.20 vs invade -0.02).",
  from: "#682",
  status: "measured",
});
