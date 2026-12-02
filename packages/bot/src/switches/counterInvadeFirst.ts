import { defineSwitch } from "./define";

/** #528: 1 (the default) lets an invasion be a step in card rules 7, 9 and 20's ways to the counter; 0 off. */
export default defineSwitch({
  name: "counterInvadeFirst",
  default: 1,
  group: "cardRules",
  option: "counterInvadeFirst",
  what: 'Card rules 7, 9 and 20 look for a short way to get enough counter power to counter the opponent\'s monster this turn. With this on, an invasion can be one of its steps, so the bot can see "invade first, then play the card into the zone the invasion opens" (a Godzilla, King of the Monsters onto the back rank, where its protection works) instead of only plays from the board as it is.',
  from: "#528",
  status: "built",
});
