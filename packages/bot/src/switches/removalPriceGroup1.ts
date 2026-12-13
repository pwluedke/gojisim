import { defineSwitch } from "./define";

/** #501 gap 4, group 1 (Monarch, Dec 13): 1 (the default) prices the single-target removal cards at 1,000; 0 leaves them unpriced. */
export default defineSwitch({
  name: "removalPriceGroup1",
  default: 1,
  group: "search",
  what: "Card rule 35's price for the removal cards that pick a single target (#501 gap 4, group 1): Despair EBP02-018, Godzilla 2000: Millennium EBP02-038 and Godzilla vs. Megaguirus EBP01-064, at 1,000, so a spend must remove something. Measured from 358 spends in the tester records: a spend that removed nothing went with losing (42.3% against 49.7% overall), and above that the amount made no difference. With `removalRank`, the best target's score counts. Needs `removalPrice` on.",
  from: "#501",
  status: "built",
});
