import { defineSwitch } from "./define";

/** #831 (R-124): 1 (the default) lets the Monster X plan cover its own battle card only when the board's counter power rises; 0 off. */
export default defineSwitch({
  name: "mxCoverGain",
  default: 1,
  group: "mxPlan",
  option: "coverGain",
  what: "The Monster X plan's rule 2: don't play a battle card on top of your own (11.5.1 destroys the covered card) unless the covered card is weaker and a color is missing. With this on, \"weaker\" is measured on the board: the play is made on the engine, and your zones' total counter power must go up. Before, the new card's power was a printed guess, and a Monster X's X counted the colors of the card it covered: the blue Monster X EBP04-047 over the white Monster X EBP03-067 looked stronger but added nothing, and destroyed a card (a tester's game, Dec 24).",
  from: "#831",
  status: "built",
});
