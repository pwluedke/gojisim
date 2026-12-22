import { defineSwitch } from "./define";

/** #658 (Paul, Dec 14, option a): 1 (the default) gives Level 90 and up 3× the searches (3 s cap; 10 s at Level 100); 0 keeps 1,000 and 1 s. */
export default defineSwitch({
  name: "hardSearch",
  default: 1,
  group: "search",
  what: "The search from Hard up (#658; Paul, Dec 21): three times the searches. Level 90 gets 2,433 instead of 811, with a 3 s cap per decision instead of 1 s. Level 100 gets the full 3,000 instead of 1,000, with a 10 s cap as a safety only, so a desktop reaches the full count (a median of about 5 s per decision on the Mac). Level 100 is never weaker than Level 90. In a fixed-count check 3,000 beat 1,000 by 100 to 85 of 168. Easy and Medium don't change. 0 brings back 1,000 searches and 1 s.",
  from: "#658",
  status: "built",
});
