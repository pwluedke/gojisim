import { defineSwitch } from "./define";

/** Set 5 play check (Dec 18): 1 (the default) offers one activation per strategy card at the root. */
export default defineSwitch({
  name: "mergeStrategyZones",
  default: 1,
  group: "search",
  what: "At the root, a strategy card's activations into different empty strategy zones are one move: only the lowest-numbered empty zone is kept. No ability or rule depends on which strategy zone a card is in, so the moves are the same, and counting them separately split the card's share of the search (Uranium Heat Beam EBP05-056: 286 + 142 visits against pass's 443 at 811 searches, though a deep search activates it at all three spots).",
  from: "Set 5 play check, Dec 18 (Monarch)",
  status: "built",
});
