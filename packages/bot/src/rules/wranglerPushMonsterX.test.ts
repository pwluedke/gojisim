import { type Action, getLegalActions, type ZoneNumber } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { add, ofCard, position, real, WRANGLER } from "../testkit/wrangler";
import { wranglerV2Verdict } from "../wranglerPlanV2";

const LANDING = "EBP01-030";

/**
 * P1 (the bot, Wrangler) in zone 4 with a rank I monster; P2's `top` in `oppAt` with `kings` Kings
 * of the Monsters (5,000 counter power each), enough at 4 to counter P1 whatever it does.
 */
function board({
  hand = [LANDING, "EBP01-002"],
  top = "EBP04-031",
  oppAt = 4 as ZoneNumber,
  kings = 4,
} = {}) {
  const { state, p1, p2 } = position(hand, 4, oppAt, 7);
  p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
  p1.rage = 0;
  p2.invadingMonsterZone = [add(state, real(top), "P2")];
  p2.rage = 3;
  state.turnFlags = { ...state.turnFlags, invasionUsed: false };
  for (const z of ([1, 2, 3, 5] as const).slice(0, kings))
    p2.zones[z] = [[add(state, real("EBP01-075"), "P2")]];
  const look = (on = true) => {
    const legal = getLegalActions(state, "P1");
    const pruned =
      wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        pushMonsterX: on,
        // A red Godzilla opponent reads as the Wrangler mirror, #787's to decide; not this test's.
        mirrorInvade: false,
      }).pruned ?? new Set<Action>();
    return { legal, pruned, left: legal.filter((a) => !pruned.has(a)) };
  };
  return { state, p1, look };
}
const invades = (actions: readonly Action[]) =>
  actions.filter((a) => a.type === "invade").length;

describe("#733 (R-96): against Monster X the Wrangler pushes with Godzilla Landing instead of invading (5.13.1, 8.6)", () => {
  it("on a turn that gets countered anyway (7.4.3), only Landing is left", () => {
    const { state, p1, look } = board();
    const { legal, left } = look();
    expect(invades(legal)).toBeGreaterThan(0);
    const plays = left.filter((a) => a.type !== "concede");
    expect(plays.length).toBeGreaterThan(0);
    expect(plays.every((a) => ofCard(state, p1, a) === LANDING)).toBe(true);
    expect(plays.every((a) => a.type === "activateStrategy")).toBe(true);
  });

  it("after the push, it doesn't invade that turn, but the other moves are open", () => {
    const { state, p1, look } = board({ hand: ["EBP01-002"] });
    p1.strategyZones[0] = [
      { card: add(state, real(LANDING), "P1"), placedOnTurn: state.turn },
    ];
    expect(invades(look().left)).toBe(0);
    expect(look().left.some((a) => a.type === "pass")).toBe(true);
    // A Landing from an earlier turn doesn't hold the invasion.
    p1.strategyZones[0][0]!.placedOnTurn = state.turn - 2;
    expect(invades(look().left)).toBeGreaterThan(0);
  });

  it("changes nothing against another deck, with the switch off, or without a Landing", () => {
    for (const { b, on } of [
      { b: board({ top: "EBP01-001" }), on: true },
      { b: board(), on: false },
      { b: board({ hand: ["EBP01-002"] }), on: true },
    ])
      expect(invades(b.look(on).left)).toBeGreaterThan(0);
  });

  it("stays out from zone 6, where a push brings their monster in reach of a win", () => {
    expect(invades(board({ oppAt: 6 }).look().left)).toBeGreaterThan(0);
  });

  it("stays out when the opponent can't counter this turn (7.4.3)", () => {
    expect(invades(board({ kings: 0 }).look().left)).toBeGreaterThan(0);
  });
});
