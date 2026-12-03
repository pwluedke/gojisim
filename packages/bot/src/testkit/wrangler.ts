// The Wrangler plan's test helpers (moved from `wranglerPlanV2.test.ts`, Paul, Dec 2), for a
// rule's own test file. Test-only.
import type {
  Action,
  GameState,
  PlayerState,
  ZoneNumber,
} from "@gojisim/engine";
import type { Decklist } from "../types";
import { adder, real, STARTERS, toP1Turn } from "./cards";

export { official, real } from "./cards";

/** 2N1XB's shape: the Wrangler monster deck and core cards. */
export const WRANGLER: Decklist = (() => {
  const main = [
    "EBP01-075",
    "EBP01-073",
    "ESC01-004",
    "EBP01-030",
    "EBP03-004",
    "EBP01-015",
    "EBP01-004",
  ].flatMap((n) => [real(n), real(n), real(n)]);
  while (main.length < 50) main.push(real("EBP01-002"));
  return {
    monsterDeck: ["EBP01-001", "ESD01-002", "EBP01-008", "EBP01-010"].map(real),
    mainDeck: main,
  };
})();

/** A card instance for the Wrangler tests (ids `w960000`, … as before the move). */
export const add = adder("w", 960000);

/** P1's main phase on `turn`: P1's monster in `at` (top EBP01-010), P2's in `oppAt`, P1's hand. */
export function position(
  hand: string[],
  at: ZoneNumber,
  oppAt: ZoneNumber,
  turn = 5,
) {
  const state = toP1Turn("wrangler-v2", STARTERS());
  const [p1, p2] = state.players as [PlayerState, PlayerState];
  state.turn = turn;
  p1.invadingMonsterZone = [add(state, real("EBP01-010"), "P1")];
  p1.monsterPosition = at;
  p1.hand = hand.map((n) => add(state, real(n), "P1"));
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    p1.zones[z] = [];
    p2.zones[z] = [];
  }
  p2.monsterPosition = oppAt;
  return { state, p1, p2 };
}

/** The card number a hand play (or rage, invasion…) uses, from P1's hand. */
export const ofCard = (state: GameState, p1: PlayerState, a: Action) =>
  "cardInstanceId" in a
    ? state.cards[
        p1.hand.find((c) => c.instanceId === a.cardInstanceId)?.cardId ?? -1
      ]?.deckCardNumber
    : undefined;
