import { defineSwitch } from "./define";

/** Monarch, Dec 17: 1 (the default) leaves out invasions that only throw a card away; 0 keeps them. */
export default defineSwitch({
  name: "zeroInvade",
  default: 1,
  group: "search",
  what: "At the root, at every level, an invasion paid with a card with no invasion icon (an [overlord] monster card back in hand) is left out when it does nothing else: it advances 0 zones (1.3.2.2) and only discards the card. It stays when it triggers anything, or when it's the only move besides conceding.",
  from: "Monarch, Dec 17 (Set 5)",
  status: "built",
});
