import { defineSwitch } from "./define";

/** #501 gap 4, group 2 (Monarch, Dec 13): 1 (the default) prices the several-target removal cards at 5,000; 0 leaves them unpriced. */
export default defineSwitch({
  name: "removalPriceGroup2",
  default: 1,
  group: "search",
  what: "Card rule 35's price for the removal cards with several targets or modes (#501 gap 4, group 2): Godzilla vs. King Ghidorah EBP02-071 and Together / The Two of the Beginning EBP04-087, at 5,000. Measured from 237 spends in the tester records: spends that removed under 5,000 won 48 to 53%, and spends of 5,000 or more won 68 to 71%, against 61.6% overall. With `removalRank`, the best mode and targets count. Needs `removalPrice` on.",
  from: "#501",
  status: "built",
});
