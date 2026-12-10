import { defineSwitch } from "./define";

/** #532: 1 keeps a GAM or King out of their monster's column; 0 (the default before Dec 10 since its check, -4 in the Wrangler build) off. */
export default defineSwitch({
  name: "wranglerSafeZone",
  default: 1,
  group: "wrangler",
  option: "safeZone",
  what: "The Wrangler plan's safe zone: a Godzilla Against Mechagodzilla or Godzilla, King of the Monsters is a card to keep. A play of one into a zone in the column of the opponent's monster (where their column removal lines up) is steered away from while the same card can go into an empty zone off your own monster's path and out of that column. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#532",
  // On under shadow mode (Paul, Dec 10, decision 896): a group proposal from a tester Bad Bot! report (#532),
  // turned on with its check reported, not blocking.
  status: "built",
});
