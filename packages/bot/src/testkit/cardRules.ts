// The card rules' test helpers (moved from `cardRules.test.ts`, Paul, Dec 2), for a rule's own
// test file. Test-only.
import {
  getLegalActions,
  type PlayerSetup,
  type PlayerState,
} from "@gojisim/engine";
import { cardRulesDead } from "../cardRules";
import { adder, real, STARTERS, toP1Turn } from "./cards";

export { official, real } from "./cards";

/** The starters the card-rule positions are built from (one object, as before the move). */
export const DECKS: [PlayerSetup, PlayerSetup] = STARTERS();

/** A card instance for the card-rule tests (ids `c970000`, … as before the move). */
export const add = adder("c", 970000);

/**
 * P1's main phase play timing: Godzilla (2023) ESD01-004 (rank IV) as its monster in zone 6, and
 * Godzilla (1995) EBP03-013 (rank IV, a Godzilla: 8.5.1) in hand, no strategy card anywhere.
 */
export function withGodzilla1995() {
  const state = toP1Turn("card-rules", DECKS);
  const [p1] = state.players as [PlayerState, PlayerState];
  p1.monsterPosition = 6;
  p1.discard.push(...p1.hand);
  p1.hand = [];
  for (const zone of p1.strategyZones) zone.length = 0;
  // This turn's monster play (8.5) is still to come.
  state.turnFlags = { ...state.turnFlags, monsterPlayed: false };
  p1.invadingMonsterZone.push(add(state, real("ESD01-004"), "P1"));
  const godzilla1995 = add(state, real("EBP03-013"), "P1");
  p1.hand.push(godzilla1995);
  /** Whether the card rules leave out playing it (the same action objects as `getLegalActions`). */
  const ruledOut = () => {
    const legal = getLegalActions(state, "P1");
    const action = legal.find(
      (a) =>
        a.type === "playMonster" &&
        a.cardInstanceId === godzilla1995.instanceId,
    );
    if (!action) throw new Error("Godzilla (1995) can't be played here");
    return cardRulesDead(state, legal, "P1").has(action);
  };
  const play = () =>
    getLegalActions(state, "P1").find(
      (a) =>
        a.type === "playMonster" &&
        a.cardInstanceId === godzilla1995.instanceId,
    );
  return { state, p1, play, ruledOut };
}
