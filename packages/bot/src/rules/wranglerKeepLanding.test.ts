import { type Action, getLegalActions } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { add, ofCard, position, real, WRANGLER } from "../testkit/wrangler";
import { wranglerV2Verdict } from "../wranglerPlanV2";

const LANDING = "EBP01-030";

/** P1 (the bot, Wrangler) in `at` with a rank I monster; P2 (another Wrangler) in zone 3. */
function board(at: 2 | 8 = 2) {
  const { state, p1, p2 } = position([LANDING, "EBP01-002"], at, 3, 3);
  p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
  p2.invadingMonsterZone = [add(state, real("EBP01-001"), "P2")];
  state.turnFlags = { ...state.turnFlags, invasionUsed: false };
  const look = (on = true) => {
    const legal = getLegalActions(state, "P1");
    const pruned =
      wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        keepLanding: on,
        // A red Godzilla opponent reads as the mirror, #787's to decide; not this test's.
        mirrorInvade: false,
      }).pruned ?? new Set<Action>();
    return { legal, pruned };
  };
  const landingInvades = (actions: readonly Action[]) =>
    actions.filter(
      (a) => a.type === "invade" && ofCard(state, p1, a) === LANDING,
    );
  return { look, landingInvades };
}

describe("#786 (R-110): the Wrangler doesn't pay an invasion with Godzilla Landing (8.6, 5.13.1)", () => {
  it("an invasion that doesn't win, paid with the Landing, is removed; the other payment stays", () => {
    const { look, landingInvades } = board();
    const { legal, pruned } = look();
    const paid = landingInvades(legal);
    expect(paid.length).toBeGreaterThan(0);
    for (const a of paid) expect(pruned.has(a)).toBe(true);
    const others = legal.filter(
      (a) => a.type === "invade" && !paid.includes(a),
    );
    expect(others.length).toBeGreaterThan(0);
    // Switch off: the Landing invasion is this rule's to remove no longer.
    const off = look(false);
    expect(landingInvades(off.legal).some((a) => !off.pruned.has(a))).toBe(
      true,
    );
  });

  it("an invasion from zone 8 that wins the game (5.13.1.1) can still be paid with it", () => {
    const { look, landingInvades } = board(8);
    const { legal, pruned } = look();
    const paid = landingInvades(legal);
    expect(paid.length).toBeGreaterThan(0);
    for (const a of paid) expect(pruned.has(a)).toBe(false);
  });

  it("with nothing but Landings in hand to pay, the invasion is left to the search", () => {
    const { state, p1, p2 } = position([LANDING, LANDING], 2, 3, 3);
    p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
    p2.invadingMonsterZone = [add(state, real("EBP01-001"), "P2")];
    state.turnFlags = { ...state.turnFlags, invasionUsed: false };
    const legal = getLegalActions(state, "P1");
    const paid = legal.filter((a) => a.type === "invade");
    expect(paid.length).toBeGreaterThan(0);
    expect(paid.every((a) => ofCard(state, p1, a) === LANDING)).toBe(true);
    const pruned =
      wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        mirrorInvade: false,
      }).pruned ?? new Set<Action>();
    for (const a of paid) expect(pruned.has(a)).toBe(false);
  });
});
