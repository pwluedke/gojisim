import type { Action, GameState, PlayerId } from "@gojisim/engine";
import { defineRule } from "./defineRule";

/** The instance ids of the battle cards `me` placed this turn (since this turn's start phase). */
function placedThisTurn(state: GameState, me: PlayerId): Set<string> {
  const ids = new Set<string>();
  for (let i = state.log.length - 1; i >= 0; i--) {
    const e = state.log[i]!;
    if (e.type === "phaseBegins" && e.payload["phase"] === "start") break;
    if (e.type === "place" && e.player === me) {
      const id = e.payload["instanceId"];
      if (typeof id === "string") ids.add(id);
    }
  }
  return ids;
}

/**
 * Card rule 41 (#621, R-79, a tester's record a253cfd6 move 43): a second battle card played into a
 * zone destroys the older one (11.5). So a battle card isn't played into a zone whose battle card
 * you placed this turn while the same card can go into an empty zone, even on your monster's path
 * (card rule 23 doesn't count those). There, the Heisei starter played Battra (Larva) into zone 3,
 * then Mechagodzilla (1993) into zone 3 too, with zones 6 and 7 empty.
 */
export default defineRule({
  id: "card rule 41",
  where: "cardRulesDead",
  order: 20,
  switch: "noStackFresh",
  keepUnderRule7: true,
  chose: "it spreads its battle cards over empty zones",
  leftOut:
    "a second battle card in that zone destroys the one it placed there this turn, while an empty zone is open",
  apply({ state, actions, me }) {
    const player = state.players.find((p) => p.id === me);
    if (!player || state.pendingChoice) return [];
    const fresh = placedThisTurn(state, me);
    if (fresh.size === 0) return [];
    const freshTop = (zone: number) =>
      player.zones[zone as 1].some((stack) => {
        const top = stack[stack.length - 1];
        return (
          top !== undefined &&
          fresh.has(top.instanceId) &&
          state.cards[top.cardId]?.type === "Battle"
        );
      });
    const plays = actions.filter(
      (a): a is Extract<Action, { type: "playBattle" }> =>
        a.type === "playBattle" && !a.onTop,
    );
    const dead: Action[] = [];
    for (const a of plays) {
      if (!freshTop(a.zone)) continue;
      const empty = plays.some(
        (b) =>
          b.cardInstanceId === a.cardInstanceId &&
          player.zones[b.zone].length === 0,
      );
      if (empty) dead.push(a);
    }
    return dead;
  },
});
