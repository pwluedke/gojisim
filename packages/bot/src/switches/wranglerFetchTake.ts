import { defineSwitch } from "./define";

/** #529: 1 (the default) takes a card at the rank II Godzilla (2023)'s invading search; 0 off. */
export default defineSwitch({
  name: "wranglerFetchTake",
  default: 1,
  group: "wrangler",
  option: "fetchTake",
  what: "The Wrangler plan's fetch: when the invading search of Godzilla (2023) ESD01-002 (your monster) can find a card, the search steers away from finding nothing. The card is free, and it's rage for this turn (the Despair line counts on it). This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#529",
  status: "built",
});
