import { afterEach, describe, expect, it } from "vitest";
import {
  advanceToDecision,
  applyAction,
  cloneState,
  cloneStateGeneric,
  type GameState,
  getLegalActions,
  isFreezeGuardOn,
  setFreezeGuard,
} from "../src";
import { newGame } from "./fixtures/state";

/** States from a few games of seeded random play, every 3rd decision. */
function sampleStates(games: number): GameState[] {
  const found: GameState[] = [];
  for (let g = 0; g < games; g++) {
    let seed = 97 + g * 31;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    let state = advanceToDecision(newGame());
    for (let n = 0; n < 300 && state.result === null; n++) {
      if (n % 3 === 0) found.push(state);
      const who = state.pendingChoice?.player ?? state.turnPlayer;
      const legal = getLegalActions(state, who).filter(
        (a) => a.type !== "concede",
      );
      if (legal.length === 0) break;
      const action = legal[Math.floor(rand() * legal.length)]!;
      state = advanceToDecision(applyAction(state, action));
    }
  }
  return found;
}

describe("cloneState's fast copy (speed, Dec 17) matches the generic copy", () => {
  const was = isFreezeGuardOn();
  afterEach(() => setFreezeGuard(was));

  it("on states from seeded random games: deep-equal, the same key order (the same JSON), and no shared objects but the catalog and log entries", () => {
    const states = sampleStates(6);
    expect(states.length).toBeGreaterThan(100);
    for (const state of states) {
      const fast = cloneState(state);
      const generic = cloneStateGeneric(state);
      expect(fast).toEqual(generic);
      expect(JSON.stringify(fast)).toBe(JSON.stringify(generic));
      expect(fast.players[0]).not.toBe(state.players[0]);
      expect(fast.players[0].hand).not.toBe(state.players[0].hand);
      if (state.players[0].hand[0])
        expect(fast.players[0].hand[0]).not.toBe(state.players[0].hand[0]);
    }
  });

  it("#693 (EBP05-058): stacks under a strategy card and waiting stacks are copied deep, in the same JSON", () => {
    setFreezeGuard(true);
    const state = advanceToDecision(newGame());
    const [me] = state.players;
    const card = me.hand[0]!;
    const stacked = me.hand[1]!;
    const waiting = me.hand[2]!;
    me.strategyZones[0].push({ card, placedOnTurn: 1, under: [[stacked]] });
    me.waitingStacks = [{ source: "x1", stacks: [[waiting.instanceId]] }];
    const fast = cloneState(state);
    expect(JSON.stringify(fast)).toBe(JSON.stringify(cloneStateGeneric(state)));
    const copied = fast.players[0];
    expect(copied.strategyZones[0][0]!.under).not.toBe(
      me.strategyZones[0][0]!.under,
    );
    expect(copied.strategyZones[0][0]!.under![0]![0]).not.toBe(stacked);
    expect(copied.waitingStacks).not.toBe(me.waitingStacks);
    expect(copied.waitingStacks![0]!.stacks[0]).not.toBe(
      me.waitingStacks[0]!.stacks[0],
    );
  });

  it("a key the fast copy doesn't know throws under the freeze guard, and is copied the generic way without it", () => {
    const state = advanceToDecision(newGame());
    const odd = {
      ...state,
      players: [{ ...state.players[0], extra: [1, 2] }, state.players[1]],
    } as unknown as GameState;
    setFreezeGuard(true);
    expect(() => cloneState(odd)).toThrow(/doesn't know: extra/);
    setFreezeGuard(false);
    const copy = cloneState(odd) as unknown as {
      players: { extra: number[] }[];
    };
    expect(copy.players[0]!.extra).toEqual([1, 2]);
    expect(copy.players[0]!.extra).not.toBe(
      (odd as unknown as { players: { extra: number[] }[] }).players[0]!.extra,
    );
  });
});
