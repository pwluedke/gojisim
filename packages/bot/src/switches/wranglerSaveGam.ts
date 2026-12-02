import { defineSwitch } from "./define";

/** #543: 1 (the default) saves the GAMs when the counter can be made without one; 0 off. */
export default defineSwitch({
  name: "wranglerSaveGam",
  default: 1,
  group: "wrangler",
  option: "saveGam",
  what: "The Wrangler plan's save of Godzilla Against Mechagodzilla: when you can still get enough counter power to counter the opponent's monster this turn without playing a GAM (with Godzilla, King of the Monsters and the plays around it), the GAM plays are steered away from and the plays of that other way are favored. Wrangler wins with protected Kings on the board, and it has more Kings than GAMs. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#543",
  status: "built",
});
