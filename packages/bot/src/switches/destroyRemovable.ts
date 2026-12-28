import { defineSwitch } from "./define";

/** Card rule 58 (#856, R-132): 1 (the default) leaves the targets a destroy can't remove out of its picks while one it can remove is left; 0 picks among them all as before. */
export default defineSwitch({
  name: "destroyRemovable",
  default: 1,
  group: "cardRules",
  option: "destroyRemovable",
  what: "A tester's Bad Bot!, auto-approved (R-132). Picking targets for its destroy, the bot leaves out the opponent's cards the destroy can't remove now (their protection holds, so the destroy wouldn't happen: 1.3.3, 5.12.1.2) while a card it can remove is still there to pick. moistmatthew's game: Level 100 King Ghidorah (2026)'s [invading] destroy of 3 picked both Super Mechagodzillas, which can't be destroyed by their opponent while that opponent's rage is 0, and left MBT-MB90 standing. Any deck.",
  from: "#856",
  status: "built",
});
