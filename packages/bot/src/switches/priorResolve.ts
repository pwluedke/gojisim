import { defineSwitch } from "./define";

/** Set 5 play check (Dec 18): 1 (the default) scores a new move's prior after its mover's own choices. */
export default defineSwitch({
  name: "priorResolve",
  default: 1,
  group: "search",
  what: "With prior visits on (Hard and up), a new move in the search starts with the static value of the state after it. When that state is the mover's own choice inside the move's effect (which card, which zone), the value was taken mid-resolution: the card had left the hand and its effect hadn't happened. Now up to 3 such choices are settled first, each with a quick pick (yes to an optional effect, otherwise the first option that isn't done or no), and the prior is scored after them; the search itself still goes on from the choice. At the Set 5 play check's King Ghidorah Emerges EBP05-061 spot its prior was -0.39 against -0.07 once resolved (pass -0.10), and Hard gave it 21 visits; 12% of strategy activations and 9% of battle-card plays stop at their mover's own choice.",
  from: "Set 5 play check, Dec 18 (Monarch)",
  status: "built",
});
