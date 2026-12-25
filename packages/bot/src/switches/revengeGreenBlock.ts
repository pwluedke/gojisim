import { defineSwitch } from "./define";

/**
 * Dec 25 (Monarch, from Paul's King Ghidorah (1965) games): 1 lets Cretaceous King Ghidorah (1998)
 * EBP03-059, a [revenge] card, block an empty zone 8 against a green deck whose monster is in zone
 * 5 or higher; card rule 17 otherwise keeps it out of zone 8. 0 (the default) is off.
 */
export default defineSwitch({
  name: "revengeGreenBlock",
  default: 0,
  group: "cardRules",
  option: "revengeGreenBlock",
  what: "Cretaceous King Ghidorah (1998) may block an empty zone 8 against a green deck whose monster is in zone 5 or higher (card rule 17 otherwise keeps a [revenge] card out of zone 8).",
  from: "Monarch, Dec 25",
  status: "built",
});
