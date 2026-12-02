import { defineSwitch } from "./define";

/** #535: 1 (the default) counts the rank I mill's likely rage toward this turn's counter; 0 off. */
export default defineSwitch({
  name: "wranglerMillChance",
  default: 1,
  group: "wrangler",
  option: "millChance",
  what: "The Wrangler plan's mill chance: with the rank I Godzilla (1954) EBP01-001 on top of your monster, its counter-phase mill adds a rage when it sends a monster card. When at least half your deck is monster cards, and you can't get enough counter power to counter the opponent's monster this turn but could with one more rage, the plays that start that way are favored. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#535",
  status: "built",
});
