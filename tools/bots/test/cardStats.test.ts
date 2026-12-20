import {
  type Action,
  advanceToDecision,
  applyAction,
  type GameRecord,
  getLegalActions,
  replay,
  startGame,
} from "@gojisim/engine";
import { buildTestDeck } from "@gojisim/cards/test-decks";
import { describe, expect, it } from "vitest";
import type { CopyEvents } from "../src/cardStats";
import { cardStatsOf } from "../src/cardStats";
import { aggregate, TOO_FEW, wilson } from "../src/cardStatsReport";

/** A whole test-deck game (ESD01 vs ESD02), each player taking the first legal non-concede action. */
function game(): GameRecord {
  const deck = (set: string, id: "P1" | "P2") => {
    const { monsterDeck, mainDeck } = buildTestDeck(set, `card-stats-${id}`);
    return { id, monsterDeck, mainDeck };
  };
  const record = {
    version: 1,
    seed: 11,
    decks: [deck("ESD01", "P1"), deck("ESD02", "P2")],
    actions: [],
  } as unknown as GameRecord;
  let state = advanceToDecision(startGame(record));
  for (let i = 0; i < 3000 && !state.result; i++) {
    const who = state.pendingChoice?.player ?? state.turnPlayer;
    const actions = getLegalActions(state, who).filter(
      (a) => a.type !== "concede",
    );
    // Prefer a hand play over passing, so copies leave the hand in several ways.
    const action = (actions.find((a) => a.type !== "pass") ??
      actions[0]) as Action;
    record.actions.push(action);
    state = advanceToDecision(applyAction(state, action));
  }
  return record;
}

describe("cardStatsOf", () => {
  const record = game();
  const stats = cardStatsOf(record);
  const end = replay(record);
  const first = advanceToDecision(startGame(record));

  it("follows every main-deck copy, monster deck left out (6.3)", () => {
    for (const setup of record.decks)
      expect(stats.copies.filter((c) => c.owner === setup.id)).toHaveLength(
        setup.mainDeck.length,
      );
  });

  it("marks the opening hand as drawn on turn 0", () => {
    for (const p of first.players) {
      const opening = stats.copies.filter((c) => c.owner === p.id && c.opening);
      expect(opening).toHaveLength(p.hand.length);
      expect(opening.every((c) => c.drawnTurn === 0)).toBe(true);
    }
  });

  it("matches the final hands: drawn, never left", () => {
    for (const p of end.players) {
      const held = [...stats.copies, ...stats.returns].filter(
        (c) => c.owner === p.id && c.drawnTurn !== null && c.exit === null,
      );
      expect(held).toHaveLength(p.hand.length);
    }
  });

  it("counts one copy out of the hand per battle-card play (4.1.4: new objects are followed by count)", () => {
    for (const setup of record.decks) {
      const plays = record.actions.filter(
        (a) =>
          a.type === "playBattle" &&
          (a as { player?: string }).player === setup.id,
      ).length;
      const exits = [...stats.copies, ...stats.returns].filter(
        (c) => c.owner === setup.id && c.exit?.kind === "playBattle",
      ).length;
      expect(exits).toBe(plays);
    }
  });

  it("never lets a copy leave the hand before it arrived", () => {
    for (const c of [...stats.copies, ...stats.returns])
      if (c.exit) {
        expect(c.drawnTurn).not.toBeNull();
        expect(c.exit.turn).toBeGreaterThanOrEqual(c.drawnTurn ?? 0);
      }
  });
});

describe("aggregate", () => {
  const copy = (card: string, over: Partial<CopyEvents>): CopyEvents => ({
    card,
    owner: "P1",
    opening: false,
    drawnTurn: null,
    exit: null,
    endPhasesHeld: 0,
    ...over,
  });

  it("measures lift against the deck's own win rate, with a Wilson range", () => {
    // 200 games, 100 wins: X is in the opening hand of 80 games, 60 of them won.
    const seats = Array.from({ length: 200 }, (_, i) => ({
      deck: "D",
      won: i < 100,
      copies: [
        copy("X", { opening: i < 60 || (i >= 100 && i < 120), drawnTurn: 0 }),
      ],
    }));
    const row = aggregate(seats)[0]!.cards.find((c) => c.card === "X")!;
    expect(row.opening.games).toBe(80);
    expect(row.opening.wins).toBe(60);
    expect(row.opening.lift).toBeCloseTo(25);
    const [low, high] = wilson(60, 80);
    expect(row.opening.low).toBeCloseTo(low);
    expect(row.opening.high).toBeCloseTo(high);
    expect(row.opening.tooFew).toBe(80 < TOO_FEW);
  });

  it("counts a drawn copy never used by game end as dead", () => {
    const seats = [
      {
        deck: "D",
        won: true,
        copies: [
          copy("Y", { drawnTurn: 1 }),
          copy("Y", { drawnTurn: 2, exit: { kind: "playBattle", turn: 3 } }),
        ],
      },
      { deck: "D", won: false, copies: [copy("Y", {})] },
    ];
    const row = aggregate(seats)[0]!.cards.find((c) => c.card === "Y")!;
    expect(row.drawnCopies).toBe(2);
    expect(row.deadRate).toBe(0.5);
  });
});
