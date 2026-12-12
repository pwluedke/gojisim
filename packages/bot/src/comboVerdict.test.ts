import type { Action, GameState } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { comboVerdict } from "./comboVerdict";
import { registerRule } from "./registry/store";
import { mark } from "./trace";

// #493-#496: the combo place runs for every deck, after the plans. Stand-in moves and state: the
// place only reads whose turn it is.
const pass = { type: "pass", player: "P1" } as Action;
const play = { type: "playBattle", player: "P1" } as unknown as Action;
const actions = [pass, play];
const state = { turnPlayer: "P1", pendingChoice: null } as unknown as GameState;

describe("comboVerdict", () => {
  it("with no combo rule registered (the web bot), argues against nothing", () => {
    expect(
      comboVerdict(state, actions, "P1", undefined, undefined, {}).size,
    ).toBe(0);
  });

  it("a registered combo rule argues against moves, for any deck; its switch off silences it; not on the opponent's turn", () => {
    registerRule({
      id: "Test combo line",
      switch: "testComboLine",
      where: "combo",
      order: 1,
      chose: "it is the test line",
      leftOut: "the test line argues against passing",
      apply({ actions: list, against }) {
        for (const a of list)
          if (a.type === "pass") mark(against, a, "Test combo line", "against");
      },
    });
    expect([
      ...comboVerdict(state, actions, "P1", undefined, undefined, {}),
    ]).toEqual([pass]);
    expect(
      comboVerdict(state, actions, "P1", undefined, undefined, {
        testComboLine: false,
      }).size,
    ).toBe(0);
    expect(
      comboVerdict(state, actions, "P2", undefined, undefined, {}).size,
    ).toBe(0);
  });
});
