import { defineSwitch } from "./define";

/** #829 (R-123): 1 (the default) looks for a two-play way to the counter before the deep look; 0 off. */
export default defineSwitch({
  name: "counterShortFirst",
  default: 1,
  group: "cardRules",
  option: "counterShortFirst",
  what: "Card rule 7 looks for a way to get enough counter power to counter this turn and forces its first play. Its look goes depth first, up to five plays, on one budget, so the first moves in the list (a strategy card whose choices are tried every way) could use the whole budget before a two-play way came up, and the bot then played the wrong card into the zone the counter needed (a tester's Ghidorat game, Dec 24: King Ghidorah (1998) into zone 3, where Mecha-King Ghidorah had to go). With this on, ways of up to two plays are looked for first, with a budget of their own; the deep look runs only when there's none.",
  from: "#829",
  status: "built",
});
