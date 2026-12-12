import { defineSwitch } from "./define";

/** #501 gap 2: 1 (the default) adds 3,000 for a removal target that guards something its owner needs; 0 doesn't. */
export default defineSwitch({
  name: "removalGuard",
  default: 1,
  group: "search",
  what: "Card rule 35's guard bonus (#501 gap 2, the sheet's Target value input): +3,000 for a removal target that guards something its owner needs. That's +3,000 once when their counter is made now and not once the targets are gone, and +3,000 for a target whose abilities keep its owner's other cards from being destroyed by the opponent. Needs `removalPrice` on.",
  from: "#501",
  status: "built",
});
