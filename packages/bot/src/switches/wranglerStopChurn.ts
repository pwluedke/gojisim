import { defineSwitch } from "./define";

/** #537: 1 (the default) stops the rage churn once the counter is made; 0 off. */
export default defineSwitch({
  name: "wranglerStopChurn",
  default: 1,
  group: "wrangler",
  option: "stopChurn",
  what: "The Wrangler plan's stop to the churn: once you have enough counter power to counter the opponent's monster, and no Godzilla, King of the Monsters in zones 1-5 still needs 3 rage, the rage discards wait and ending the turn is allowed, so the monster cards stay in hand for later turns. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#537",
  status: "built",
});
