import { type Action, type GameState, type PlayerId } from "@gojisim/engine";
import { getLegalActions } from "../legal";
import { cardRulesDead } from "../cardRules";
import { playOut } from "../mxPlan";
import { mark } from "../trace";
import { DESPAIR, GAM } from "../wranglerPlan";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan reset then Despair";

const numberOf = (state: GameState, me: PlayerId, id: string | undefined) => {
  const player = state.players.find((p) => p.id === me);
  const card = player?.hand.find((c) => c.instanceId === id);
  return card ? state.cards[card.cardId]?.deckCardNumber : undefined;
};

/** Despair plays from `me`'s hand that no card rule removes (card rule 22: a live target). */
function liveDespair(state: GameState, me: PlayerId): boolean {
  if (state.result || state.pendingChoice || state.turnPlayer !== me)
    return false;
  const legal = getLegalActions(state, me);
  const despair = legal.filter(
    (a) =>
      a.type === "activateStrategy" &&
      numberOf(state, me, a.cardInstanceId) === DESPAIR,
  );
  if (despair.length === 0) return false;
  const dead = cardRulesDead(state, legal, me);
  return despair.some((a) => !dead.has(a));
}

/**
 * #322 (a tester's record 63637e58 move 59): Despair EBP02-018 in hand can't hit anything while
 * the opponent's 3 rage keeps their Kings from being destroyed, but an invasion makes Godzilla
 * Against Mechagodzilla EBP01-073 set their rage to 0, and then Despair does. Such an invasion is
 * freed from the plan's holds: played out (its choices on their first option), it lowers the
 * opponent's rage and leaves a Despair that no card rule removes. An invasion paid with Despair or
 * Godzilla Against Mechagodzilla stays held (the line needs both).
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 20,
  switch: "wranglerResetDespair",
  chose:
    "the invasion makes Godzilla Against Mechagodzilla reset the opponent's rage, so Despair can then destroy a King",
  leftOut:
    "invading first resets the opponent's rage, so Despair can then destroy a King",
  apply({ state, actions, me, against, rescued }) {
    if (state.pendingChoice || state.turnPlayer !== me) return;
    const player = state.players.find((p) => p.id === me);
    const opponent = state.players.find((p) => p.id !== me);
    if (!player || !opponent) return;
    if (
      !player.hand.some(
        (c) => state.cards[c.cardId]?.deckCardNumber === DESPAIR,
      )
    )
      return;
    // Only while Despair has nothing it can hit now.
    if (liveDespair(state, me)) return;
    const invades = actions.filter(
      (a): a is Extract<Action, { type: "invade" }> =>
        a.type === "invade" &&
        ![DESPAIR, GAM].includes(numberOf(state, me, a.cardInstanceId) ?? ""),
    );
    for (const a of invades) {
      const after = playOut(state, a);
      const them = after?.players.find((p) => p.id === opponent.id);
      if (!after || !them || them.rage >= opponent.rage) continue;
      if (!liveDespair(after, me)) continue;
      against.delete(a);
      mark(rescued, a, ID, "freed");
    }
  },
});
