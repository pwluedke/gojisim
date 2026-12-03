import { describe, expect, it } from "vitest";
import { advanceToDecision, createGame, reseedHidden } from "../src";
import { testGameOptions } from "./fixtures/cards";

describe("reseedHidden (position checks: one position, many futures)", () => {
  const start = advanceToDecision(createGame(testGameOptions(7)));
  const ids = (cards: { instanceId: string }[]) =>
    cards.map((c) => c.instanceId);

  it("6.3.1.3: each main deck is shuffled again; the same seed gives the same order, another seed another order", () => {
    const a = reseedHidden(start, "pos-1");
    const again = reseedHidden(start, "pos-1");
    const b = reseedHidden(start, "pos-2");
    for (const i of [0, 1]) {
      const deck = ids(start.players[i]!.deck);
      expect(ids(a.players[i]!.deck)).toEqual(ids(again.players[i]!.deck));
      expect([...ids(a.players[i]!.deck)].sort()).toEqual([...deck].sort());
      expect(ids(a.players[i]!.deck)).not.toEqual(ids(b.players[i]!.deck));
    }
    expect(a.rngState).toBe(again.rngState);
    expect(a.rngState).not.toBe(b.rngState);
  });

  it("6.3.1.2: the board, hands, discard piles and monster decks (in order) are kept, and the original state is untouched", () => {
    const before = JSON.stringify(start);
    const a = reseedHidden(start, "pos-3");
    for (const i of [0, 1]) {
      const p = start.players[i]!;
      const q = a.players[i]!;
      expect(ids(q.hand)).toEqual(ids(p.hand));
      expect(ids(q.discard)).toEqual(ids(p.discard));
      expect(ids(q.monsterDeck)).toEqual(ids(p.monsterDeck));
      expect(JSON.stringify(q.zones)).toBe(JSON.stringify(p.zones));
      expect(q.monsterPosition).toBe(p.monsterPosition);
    }
    expect(a.turn).toBe(start.turn);
    expect(JSON.stringify(start)).toBe(before);
  });
});
