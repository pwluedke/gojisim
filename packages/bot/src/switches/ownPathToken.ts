import { defineSwitch } from "./define";

/** Card rule 21b (#392): 1 (the default) keeps your own tokens off your monster's path; 0 is off. */
export default defineSwitch({
  name: "ownPathToken",
  default: 1,
  group: "cardRules",
  option: "ownPathToken",
  what: "Card rule 21b: when you choose the zone for one of your own tokens (a SpaceGodzilla Crystal), don't put it into the next two zones your own monster will move into (its advance or invasion would crush it there) while a zone outside them is offered.",
  from: "#392",
  status: "built",
});
