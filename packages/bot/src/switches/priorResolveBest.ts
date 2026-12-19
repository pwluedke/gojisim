import { defineSwitch } from "./define";

/** Dec 18 (Monarch): 1 (the default) settles small choices in a prior with the static-best option. */
export default defineSwitch({
  name: "priorResolveBest",
  default: 1,
  group: "search",
  what: "With `priorResolve`, a choice of the mover's own inside a new move's effect with up to 6 options is settled with the option whose static value is best for the mover, not the quick pick (the first option); bigger choices keep the quick pick, and at most 3 choices are settled as before. At the Destoroyah Blue study's SpaceG spot (Destoroyah Flying Form EBP01-054's evolution), the quick pick took a poor card, so \"accept\" started no better than \"decline\" and was never searched; with the best picks it is 0.49-0.76 above, as 20k searches find.",
  from: "Destoroyah Blue study, Dec 18 (Monarch)",
  status: "built",
});
