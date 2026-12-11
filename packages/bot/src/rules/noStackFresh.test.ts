import { readFileSync } from "node:fs";
import {
  advanceToDecision,
  applyAction,
  getLegalActions,
  type GameRecord,
  type GameState,
  type PlayerId,
  type PlayerState,
  replayAll,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead } from "../cardRules";
import { add, real, withGodzilla1995 } from "../testkit/cardRules";
import { traceSink } from "../trace";

describe("card rule 41 (#621, a tester's record a253cfd6 move 43): a battle card placed this turn isn't overwritten while an empty zone is open", () => {
  /** P1's main phase; plays a battle card into zone 3 first, then asks about a second card. */
  const afterFirstPlay = () => {
    const { state, p1 } = withGodzilla1995();
    p1.monsterPosition = 5;
    for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
    const first = add(state, { ...real("ESD01-012"), rank: 1 }, "P1");
    const second = add(state, { ...real("ESD01-012"), rank: 1 }, "P1");
    p1.hand = [first, second];
    const play = getLegalActions(state, "P1").find(
      (a) =>
        a.type === "playBattle" &&
        a.cardInstanceId === first.instanceId &&
        a.zone === 3 &&
        !a.onTop,
    );
    if (!play) throw new Error("no play into zone 3");
    const next = advanceToDecision(applyAction(state, play));
    const me = next.players.find((p) => p.id === "P1") as PlayerState;
    return { state: next, me, second };
  };

  it("11.5: a second battle card in zone 3 would destroy the one placed there this turn, so that play is removed while zone 7 is empty", () => {
    const { state, second } = afterFirstPlay();
    const legal = getLegalActions(state, "P1");
    const into = (zone: number) =>
      legal.find(
        (a) =>
          a.type === "playBattle" &&
          a.cardInstanceId === second.instanceId &&
          a.zone === zone &&
          !a.onTop,
      );
    const removedBy41 = (options: Record<string, boolean>) => {
      const sink = traceSink();
      cardRulesDead(state, legal, "P1", undefined, options, sink);
      return sink.notes
        .filter((n) => n.id === "card rule 41" && n.effect === "removed")
        .flatMap((n) => n.actions);
    };
    expect(removedBy41({})).toContain(into(3));
    // Empty zones aren't touched.
    expect(removedBy41({})).not.toContain(into(7));
    // With the switch off, card rule 41 removes nothing.
    expect(removedBy41({ noStackFresh: false })).toEqual([]);
  });

  it("with no empty zone left, the play stays (the rule never leaves the card without a play)", () => {
    const { state, me, second } = afterFirstPlay();
    for (const z of [1, 2, 4, 5, 6, 7, 8] as const)
      me.zones[z] = [[add(state, { ...real("ESD01-012"), rank: 1 }, "P1")]];
    const legal = getLegalActions(state, "P1");
    const into3 = legal.find(
      (a) =>
        a.type === "playBattle" &&
        a.cardInstanceId === second.instanceId &&
        a.zone === 3 &&
        !a.onTop,
    );
    if (!into3) return; // no plain play left into zone 3 on this board
    const off = cardRulesDead(state, legal, "P1", undefined, {
      noStackFresh: false,
    });
    expect(cardRulesDead(state, legal, "P1").has(into3)).toBe(off.has(into3));
  });

  it("the tester's game (a253cfd6 move 43): Mechagodzilla (1993) into zone 3 or 4, each holding a card placed this turn, is removed; card rule 7 then takes zone 6 or 7", () => {
    const position = JSON.parse(
      readFileSync(
        new URL(
          "../../../../tools/bots/positions/heisei-621-at-43.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as { record: GameRecord };
    const state = replayAll(position.record).at(-1) as GameState;
    const me = state.turnPlayer as PlayerId;
    const legal = getLegalActions(state, me);
    const sink = traceSink();
    const dead = cardRulesDead(
      state,
      legal,
      me,
      undefined,
      { rule7Lethal: false },
      sink,
    );
    const zoneOf = (a: { type: string }) =>
      a.type === "playBattle" ? (a as { zone: number }).zone : null;
    const live = legal.filter((a) => !dead.has(a)).map(zoneOf);
    expect(live.sort()).toEqual([6, 7]);
    const forced = sink.notes
      .filter((n) => n.id === "card rule 7" && n.effect === "forced")
      .flatMap((n) => n.actions.map(zoneOf));
    expect(forced.sort()).toEqual([6, 7]);
  });
});
