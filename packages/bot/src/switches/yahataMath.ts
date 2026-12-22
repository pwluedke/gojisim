import { defineSwitch } from "./define";

/** Card rule 52 (Paul, Dec 22): 1 (the default) plays Operation Yahata only for a win now or a certain counter; 0 off. */
export default defineSwitch({
  name: "yahataMath",
  default: 1,
  group: "cardRules",
  option: "yahataMath",
  what: "Card rule 52, Operation Yahata EBP05-067 only with the math done: it's played only when an invasion after it wins this turn (their zone 8 crushed clear), or when after it the counter is certain with at most one more strategy card (a Gravity Beam) and up to four battle card plays from hand (King Ghidorah (2024) is legal once their monster is in zone 8), counting only cards in hand and on the board, no draws. Otherwise it's held, or discarded to invade. Card rule 10 (no advance without a counter or zone 8 block to follow) leaves Yahata to this rule while it's on. Any deck that runs it.",
  from: "Paul, Dec 22",
  // Paul's direct request (Dec 22, 12:56): ships on CI green; its paired check is reported, not a gate.
  status: "built",
});
