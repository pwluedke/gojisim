import {
  type Action,
  counterPowerOf,
  getLegalActions,
  getThreat,
  type PlayerState,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead, rescuedPlays } from "../cardRules";
import { playOut } from "../mxPlan";
import { adder, real, STARTERS, toP1Turn } from "../testkit/cards";
import { disruptingInvasions } from "./invadeDisrupts";

/**
 * P1's turn: its monster in zone 4 is Thousand-Year Dragon King Ghidorah EBP03-029 (rank IV) with
 * `under` cards under it; its [invading] ability (7 or more under) can destroy every battle card.
 * P2's battle cards (King Caesar (2004) ×5, Kamacuras (2004), Gigan (2004)) give it enough counter
 * power to counter P1; P1 holds Baragon (2001) and Godzilla Landing.
 */
function board(under: number) {
  const add = adder("v", 986000);
  const state = toP1Turn("invade-disrupts", STARTERS());
  const [p1, p2] = state.players as [PlayerState, PlayerState];
  p1.invadingMonsterZone = [
    ...Array.from({ length: under }, () => add(state, real("ESD01-016"), "P1")),
    add(state, real("EBP03-029"), "P1"),
  ];
  p1.monsterPosition = 4;
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    p1.zones[z] = [];
    p2.zones[z] = [];
  }
  p2.zones[1] = [[add(state, real("EBP04-057"), "P2")]];
  p2.zones[2] = [[add(state, real("EBP04-038"), "P2")]];
  p2.zones[8] = [[add(state, real("EBP04-066"), "P2")]];
  p2.zones[3] = [[add(state, real("EBP04-057"), "P2")]];
  p2.zones[6] = [[add(state, real("EBP04-057"), "P2")]];
  p2.zones[4] = [[add(state, real("EBP04-057"), "P2")]];
  p2.zones[7] = [[add(state, real("EBP04-057"), "P2")]];
  p1.hand = ["EBP03-024", "EBP01-030"].map((n) => add(state, real(n), "P1"));
  return { state, p2, legal: getLegalActions(state, "P1") };
}

const invades = (legal: readonly Action[]) =>
  legal.filter((a) => a.type === "invade");

describe("card rule 39 (#448, a tester's record 330ee5c5 move 57): an invasion that strips the opponent is taken (7.4.3)", () => {
  it("with 7 cards under the rank IV, invading destroys their battle cards and leaves them no counter power: every other move is removed", () => {
    const b = board(7);
    expect(invades(b.legal).length).toBeGreaterThan(0);
    // The premise: played out, an invasion leaves the opponent no battle card and 0 counter power.
    const after = playOut(b.state, invades(b.legal)[0]!);
    const theirs = after?.players[1] as PlayerState;
    expect(
      Object.values(theirs.zones).every((stacks) => stacks.length === 0),
    ).toBe(true);
    expect(counterPowerOf(after!, theirs)).toBe(0);
    // And before it, they could counter (their counter power reached the bot's threat).
    expect(counterPowerOf(b.state, b.p2)).toBeGreaterThanOrEqual(
      getThreat(b.state, "P1"),
    );
    expect(disruptingInvasions(b.state, b.legal, "P1")).toEqual(
      invades(b.legal),
    );
    const on = { invadeDisrupts: true };
    const dead = cardRulesDead(b.state, b.legal, "P1", undefined, on);
    for (const a of b.legal)
      if (a.type !== "concede") expect(dead.has(a)).toBe(a.type !== "invade");
    // Rules 7 and 9 stand down: they free nothing here.
    expect(rescuedPlays(b.state, b.legal, "P1", undefined, on).size).toBe(0);
    // `invadeDisrupts` off: the invasions aren't taken by it.
    const off = cardRulesDead(b.state, b.legal, "P1", undefined, {
      invadeDisrupts: false,
    });
    expect(b.legal.some((a) => a.type !== "invade" && !off.has(a))).toBe(true);
  });

  it("with 5 cards under it (6 once the invasion's cost goes under), the invading ability can't fire: the crush of the zone it enters (11.3) doesn't count, and nothing is taken", () => {
    const b = board(5);
    expect(disruptingInvasions(b.state, b.legal, "P1")).toEqual([]);
    const dead = cardRulesDead(b.state, b.legal, "P1", undefined, {
      invadeDisrupts: true,
    });
    const on = new Set(b.legal.filter((a) => dead.has(a)));
    const off = cardRulesDead(b.state, b.legal, "P1", undefined, {
      invadeDisrupts: false,
    });
    expect(on).toEqual(new Set(b.legal.filter((a) => off.has(a))));
  });
});
