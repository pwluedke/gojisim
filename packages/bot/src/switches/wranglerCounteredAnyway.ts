import { defineSwitch } from "./define";

/** #457: 1 (the default) moves the turn forward when the opponent counters it anyway; 0 off. */
export default defineSwitch({
  name: "wranglerCounteredAnyway",
  default: 1,
  group: "wrangler",
  option: "counteredAnyway",
  what: "The Wrangler plan's rule for a turn that's countered anyway: when the opponent's counter power is at least the highest threat the bot can reach this turn (its best monster play plus 5,000 for each monster card left to rage), rage discards and passing are argued against and invasions are freed. It stays out while a removal card could lower their counter power, and while a rage discard would reach 3 rage with a King on the board or in hand, or 2 rage with Despair and a battle card of theirs to hit. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#457",
  status: "built",
});
