import { defineSwitch } from "./define";

/** #733 (R-96): 1 (the default) plays Godzilla Landing instead of invading against Monster X; 0 off. */
export default defineSwitch({
  name: "wranglerPushMonsterX",
  default: 1,
  group: "wrangler",
  option: "pushMonsterX",
  what: "The Wrangler plays Godzilla Landing EBP01-030 instead of invading, against Monster X only: on a turn the opponent counters whatever the bot does, with no counter of its own in reach and their monster in zone 5 or lower, it plays one Landing to push their monster and doesn't invade that turn (unless invading wins). Against other decks nothing changes. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#733",
  // A tester's idea, on Paul's approval (R-96, Dec 21, decision 909): the check is recorded, not a gate.
  status: "built",
});
