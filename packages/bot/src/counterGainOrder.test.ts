import {
  advanceToDecision,
  applyAction,
  counterPowerOf,
  getThreat,
  type Action,
  type GameState,
  type PlayerState,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { finalCounterPlays, forcedPlays } from "./cardRules";
import { getLegalActions } from "./legal";
import { counters } from "./rules";
import { add, DECKS, real } from "./testkit/cardRules";
import { toP1Turn } from "./testkit/cards";

const GIGAN = "EBP04-066";
const ANGUIRUS = "EBP02-016";
const KING_CAESAR = "EBP02-010";
const MANDA = "EBP03-056";

/**
 * #833 (R-125, a tester's Bad Bot! vs the Level 100 Monster X deck, Dec 24; a made-up board):
 * their monster deck is empty, so this turn's counter wins the game (1.2.1.2) and card rule 36
 * looks for a way to it. Two plays into empty zones make it (7.4.2). Down the move list in order,
 * rule 36 took the first move that reached the counter at all: a play into zone 1, on top of your
 * own card (11.5.1).
 */
describe("#833 counterGainOrder", () => {
  const build = () => {
    const state = toP1Turn("gain-order", DECKS);
    const [p1, p2] = state.players as [PlayerState, PlayerState];
    state.turn = 9;
    state.turnFlags = { invasionUsed: false, monsterPlayed: false };
    p1.monsterPosition = 5;
    for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
      p1.zones[z] = [];
      p2.zones[z] = [];
    }
    for (const zone of p1.strategyZones) zone.length = 0;
    for (const z of [1, 2, 3, 8] as const)
      p1.zones[z] = [[add(state, real(MANDA), "P1")]];
    p1.hand = [KING_CAESAR, GIGAN, GIGAN, MANDA, ANGUIRUS].map((n) =>
      add(state, real(n), "P1"),
    );
    p2.monsterPosition = 7;
    p2.monsterDeck = [];
    p2.rage = 3;
    return state;
  };
  const step = (s: GameState, a: Action) =>
    advanceToDecision(applyAction(s, a));

  const zoneOf = (s: GameState, a: Action) => ("zone" in a ? a.zone : 0);
  const cardOf = (s: GameState, a: Action) => {
    const me = s.players[0] as PlayerState;
    const c =
      "cardInstanceId" in a
        ? me.hand.find((h) => h.instanceId === a.cardInstanceId)
        : undefined;
    return c ? s.cards[c.cardId]?.deckCardNumber : undefined;
  };
  const power = (s: GameState) =>
    counterPowerOf(s, s.players[0] as PlayerState);

  it("switch off (1.2.1.2, 11.5.1): rule 36 forces the first move in the list that reaches the counter, King Caesar on top of your card in zone 1, which lowers your counter power", () => {
    const s = build();
    expect(counters(s, "P1")).toBe(false);
    expect(getThreat(s, "P2")).toBeGreaterThan(power(s));
    const legal = getLegalActions(s, "P1");
    const old = [...forcedPlays(s, legal, "P1", { counterGainOrder: false })];
    expect(old).toHaveLength(1);
    expect(cardOf(s, old[0]!)).toBe(KING_CAESAR);
    expect(zoneOf(s, old[0]!)).toBe(1);
    expect(power(step(s, old[0]!))).toBeLessThan(power(s));
  });

  it("7.4.2: rule 36 takes the shortest ways, two plays here: each forced play leaves the counter a play away, Gigan into an empty zone among them", () => {
    const s = build();
    const legal = getLegalActions(s, "P1");
    const forced = [...forcedPlays(s, legal, "P1", {})];
    expect(forced.length).toBeGreaterThan(0);
    for (const a of forced) {
      const t = step(s, a);
      expect(counters(t, "P1")).toBe(false);
      const next = getLegalActions(t, "P1").some((b) => {
        try {
          const u = step(t, b);
          return !u.pendingChoice && counters(u, "P1");
        } catch {
          return false;
        }
      });
      expect(next).toBe(true);
    }
    expect(
      forced.some((a) => cardOf(s, a) === GIGAN && zoneOf(s, a) === 4),
    ).toBe(true);
    // The same set from rule 36 itself, as the search's own call asks it.
    expect(finalCounterPlays(s, legal, "P1", true).size).toBe(forced.length);
  });
});
