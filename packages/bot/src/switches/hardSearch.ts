import { defineSwitch } from "./define";

/** #658 (Paul, Dec 14, option a): 1 (the default) gives Hard 3× the searches and a 3 s cap per decision; 0 keeps 1,000 and 1 s. */
export default defineSwitch({
  name: "hardSearch",
  default: 1,
  group: "search",
  what: "Hard's search (#658): Hard (Level 90) only, three times the searches (2,433 instead of 811) and a 3 s cap per decision instead of 1 s; Level 100 keeps its time-limited search (Monarch, Dec 18). In a fixed-count check 3,000 beat 1,000 by 100 to 85 of 168; on a desktop a decision then stops at about 1,700 searches (the cap), so a bot turn thinks about 9–12 s. Easy and Medium don't change.",
  from: "#658",
  status: "built",
});
