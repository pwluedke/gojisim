import {
  type Action,
  type CardInstance,
  destroyProtected,
  type GameState,
  type PlayerId,
  resolvingEffect,
  ZONE_NUMBERS,
} from "@gojisim/engine";
import { defineRule } from "./defineRule";

export const ID = "card rule 58";

/** The opponent's card in play with this instance id (zones and strategy zones), if any. */
function theirCard(
  state: GameState,
  me: PlayerId,
  instanceId: string,
): CardInstance | undefined {
  const them = state.players.find((p) => p.id !== me);
  if (!them) return undefined;
  for (const z of ZONE_NUMBERS)
    for (const stack of them.zones[z])
      for (const c of stack) if (c.instanceId === instanceId) return c;
  for (const slot of them.strategyZones.flat())
    if (slot.card.instanceId === instanceId) return slot.card;
  return undefined;
}

/**
 * Card rule 58 (#856, R-132): picking targets for your destroy, leave out the opponent's cards it
 * can't destroy now (their protection holds, 1.3.3: the destroy just doesn't happen, 5.12.1.2)
 * while a card it can destroy is still there to pick. moistmatthew's game: Level 100 King
 * Ghidorah (2026)'s [invading] destroy of 3 picked both Super Mechagodzillas EBP03-053 (they can't
 * be destroyed by their opponent while that opponent's rage is 0) and left MBT-MB90 standing.
 */
export function unremovable(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const choice = state.pendingChoice;
  const r = state.resolution;
  if (!choice || choice.player !== me || choice.kind !== "target" || !r)
    return [];
  const effect = resolvingEffect(state);
  if (!effect || effect.effect !== "destroy") return [];
  const cause = r.standby.abilityId;
  const shielded: Action[] = [];
  let open = false;
  for (const a of actions) {
    if (a.type !== "choose") continue;
    const card = theirCard(state, me, a.optionId);
    if (card && destroyProtected(state, card, cause)) shielded.push(a);
    else if (card) open = true;
  }
  return open ? shielded : [];
}

export default defineRule({
  id: ID,
  where: "cardRulesDead",
  order: 58,
  switch: "destroyRemovable",
  chose: "the destroy can remove this card",
  leftOut:
    "the destroy can't remove that card now (its protection holds), and a card it can remove is still there to pick",
  apply({ state, actions, me }) {
    return unremovable(state, actions, me);
  },
});
