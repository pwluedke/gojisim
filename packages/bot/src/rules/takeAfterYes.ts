import { weakEvolutions } from "../cardRules";
import { defineRule } from "./defineRule";

/**
 * Card rule 38 (#566, a tester's record d8e97483 move 31): an Evolution (12.6) is a "you may"
 * (10.5.4), and its deck search (12.6.2) starts only after your Yes. At that search, finding
 * nothing (`done`, 5.8.1.2) is removed while a card can be taken: the Yes already chose to evolve.
 * A pick card rule 12 leaves out (no stronger than the evolving card) doesn't count: with only
 * those, finding nothing stays. (There, the bot said Yes to a Monster X evolution and then found
 * nothing.)
 */
export default defineRule({
  id: "card rule 38",
  where: "cardRulesDead",
  order: 10,
  switch: "takeAfterYes",
  chose: "it said yes to the evolution, so it takes the card the search found",
  leftOut:
    "finding nothing here undoes the yes to the evolution and shuffles the deck for nothing",
  apply({ state, actions, me }) {
    const choice = state.pendingChoice;
    if (!choice || choice.player !== me || choice.rule !== "12.6.2") return [];
    const picks = actions.filter((a) => a.type === "choose");
    const done = picks.filter((a) => a.optionId === "done");
    const weak = new Set(weakEvolutions(state, actions, me));
    const cards = picks.filter((a) => a.optionId !== "done" && !weak.has(a));
    return done.length > 0 && cards.length > 0 ? done : [];
  },
});
