import { defineSwitch } from "./define";

/** #680 (misplay study 2, pattern B; decision 809): 1 (the default) makes every "against" a prior penalty on the argued moves only; 0 the old lasting head start for every other move. */
export default defineSwitch({
  name: "againstPenalty",
  default: 1,
  group: "search",
  what: "How a plan or rule argues against moves: 1 gives the moves it argues against a prior penalty (minus a play rule's bonus) and leaves every other move alone; 0 is the old way, a lasting head start (0.2, in the root's UCB score too) for every move it doesn't argue against, which outweighed real value gaps: in the misplay study 2, passing won at 8 spots where the search valued an invasion higher. Covers the Monster X, Wrangler, Tangler, SpaceG and Red Fest plans, the no-plan play, the combo lines and card rule 35. The plans' favored moves keep their head start.",
  from: "#680",
  status: "built",
});
