import { defineSwitch } from "./define";

/** Card rule 35's measured price (#501 step 2): 1 (the default) prices the Heat Ray family at 10,000; 0 at 5,000. */
export default defineSwitch({
  name: "removalPriceMeasured",
  default: 1,
  group: "search",
  what: "Card rule 35's price for the Heat Ray family (ESD01-016, EBP04-084, EPR-005, EBP03-072, PR-014), measured from game records: 10,000 counter power instead of the 5,000 estimate. Spends under 3,000 went with clearly worse results and spends of 10,000 and over with clearly better; 5,000 to 9,999 sat below average for the bot. Needs `removalPrice` on.",
  from: "#501",
  status: "built",
});
