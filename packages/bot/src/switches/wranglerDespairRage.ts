import { defineSwitch } from "./define";

/** #810 (R-117): 1 (the default) keeps the Wrangler dig from freeing Despair below 2 rage; 0 off. */
export default defineSwitch({
  name: "wranglerDespairRage",
  default: 1,
  group: "wrangler",
  option: "despairRage",
  what: "The Wrangler plan's dig (v2.2, #318: with no battle card in hand, play cards out of the hand so the end phase draws more) freed Despair EBP02-018 even when it would destroy nothing, over card rules 22 and 22b. Despair destroys only if your monster has 2 or more rage. With this on, the dig frees Despair only at 2 or more rage; below that it stays out, so the bot gains rage first (the dig frees those discards) and plays Despair once it can destroy, or holds it (a tester's game, turn 7: Despair at 0 rage destroyed nothing).",
  from: "#810",
  status: "built",
});
