import { defineSwitch } from "./define";

/** #680 (misplay study 2, pattern B; decision 809), narrow version: 1 (the default) makes the no-plan play's "against" (`noPlanInvade`, `noPlanUse`) a prior penalty on the argued moves only; 0 the old lasting head start for every other move. The plans keep the old way. */
export default defineSwitch({
  name: "againstPenalty",
  default: 1,
  group: "search",
  what: "How the no-plan play (#460: a deck with no plan of its own) argues against moves: 1 gives the moves it argues against (an invasion that doesn't win, an unneeded strategy) a prior penalty, minus a play rule's bonus, and leaves every other move alone; 0 is the old way, a lasting head start (0.2, in the root's UCB score too) for every move it doesn't argue against, which outweighed real value gaps: in the misplay study 2, passing won at 4 no-plan spots where the search valued an invasion higher. The plans (Monster X, Wrangler, Tangler, SpaceG, Red Fest), the combo lines and card rule 35 keep the old way: applied to all of them, the Wrangler set read 128 vs 142 of 228 (−14).",
  from: "#680",
  status: "built",
});
