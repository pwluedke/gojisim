import { defineSwitch } from "./define";

/** Card rule 36 (#533): 1 (the default) looks further for the counter that wins the game; 0 off. */
export default defineSwitch({
  name: "finalCounter",
  default: 1,
  group: "cardRules",
  option: "finalCounter",
  what: "Card rule 36: when the opponent's monster deck is empty, countering their monster this turn wins the game. The bot then looks further for a way to get enough counter power (up to 9 of its own plays and invasions, such as two Godzilla Landings, rage discards, an invasion and the battle cards it opens up), and takes the first play of the way it finds before anything else.",
  from: "#533",
  status: "built",
});
