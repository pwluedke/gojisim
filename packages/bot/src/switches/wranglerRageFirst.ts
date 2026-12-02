import { defineSwitch } from "./define";

/** #507: 1 (the default) rages first when its destroy hits and the reset counter stays; 0 off. */
export default defineSwitch({
  name: "wranglerRageFirst",
  default: 1,
  group: "wrangler",
  option: "rageFirst",
  what: "The Wrangler plan's rage-first order: when an invasion that triggers Godzilla Against Mechagodzilla EBP01-073's rage reset gives you enough counter power to counter the opponent's monster right away, a rage gain whose Godzilla (2023) EBP01-010 destroy hits one of their cards now, after which that invasion is still there, goes first and the invasion waits (rage, invade, rage), so both destroys land. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#507",
  status: "built",
});
