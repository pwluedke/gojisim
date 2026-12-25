import { defineSwitch } from "./define";

/** #814 (R-119): 1 (the default) removes a no-plan deck's invasion for nothing while their monster is in zone 7 or 8; 0 off. */
export default defineSwitch({
  name: "noPlanInvadeHold",
  default: 1,
  group: "search",
  what: "For a deck with no plan of its own (Ghidorat, for one): while the opponent's monster is in zone 7 or 8, the invasions `noPlanInvade` (rule 2) argues against (one that doesn't win the game now and has no [invading] ability or counter behind it) are removed, not only argued against, as #792 does in the Wrangler mirror. Moving deeper for nothing there spends a card and gives their counter the turn (a tester's game: the bot invaded with Mecha-King Ghidorah, and their counter won next turn). Passing comes back if nothing else is left. Needs `noPlanInvade` and the play rules (`rules`).",
  from: "#814",
  status: "built",
});
