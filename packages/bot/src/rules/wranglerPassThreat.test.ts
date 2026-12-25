import { type Action, getLegalActions, getThreat } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { add, position, real, WRANGLER } from "../testkit/wrangler";
import { wranglerV2Verdict } from "../wranglerPlanV2";

/**
 * A made-up turn like Ian's turn 7 (#839): the bot (P1, Wrangler) in zone 4 with Godzilla (1954) at
 * 0 rage (threat 5,000), two monster cards in hand (Godzilla (2004), Godzilla (2023) EBP05-006),
 * and the opponent's Wrangler in zone 4. A push of 2 zones puts the monster in zone 6, where
 * Godzilla (2023) ESC01-004 (rank 6) counters with 5,000, or 10,000 at 3 rage (7.4.3, 8.2.1).
 */
function board(rage = 0, at: 1 | 2 | 3 | 4 = 4) {
  const { state, p1, p2 } = position(
    ["EBP01-008", "EBP05-006", "EBP01-075", "EPR-005"],
    at,
    4,
    7,
  );
  p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
  p2.invadingMonsterZone = [add(state, real("EBP01-001"), "P2")];
  p1.rage = rage;
  const legal = getLegalActions(state, "P1");
  const look = (passThreat = true) => {
    // #841's no-plan rage (a separate switch, not on this branch's options type) also holds passes
    // with no battle card to play; pinned off.
    const pinned: Record<string, boolean> = { noPlanRage: false };
    const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, WRANGLER, {
      ...pinned,
      passThreat,
    });
    return { ...v, pruned: v.pruned ?? new Set<Action>() };
  };
  const of = (t: Action["type"]) => legal.filter((a) => a.type === t);
  return { state, look, of };
}

describe("#839 (R-127, Ian's Wrangler mirror): before passing, the threat goes past a one-card counter after a push (7.2.4, 7.4.3, 8.2.1)", () => {
  it("at 5,000 threat, one battle card counters in zone 6: rage discards are freed and passing waits; off, conserve rage frees the pass", () => {
    const { state, look, of } = board();
    expect(getThreat(state, "P1")).toBe(5000);
    expect(of("gainRage").length).toBeGreaterThan(0);
    const v = look();
    for (const a of of("gainRage")) {
      expect(v.rescued.has(a)).toBe(true);
      expect(v.pruned.has(a)).toBe(false);
    }
    for (const a of of("pass")) {
      expect(v.pruned.has(a)).toBe(true);
      expect(v.rescued.has(a)).toBe(false);
    }
    const off = look(false);
    for (const a of of("pass")) expect(off.pruned.has(a)).toBe(false);
  });

  it("at 1 rage (10,000) it still waits: Godzilla (2023) ESC01-004 reaches 10,000 at 3 rage", () => {
    const { look, of } = board(1);
    const v = look();
    for (const a of of("pass")) expect(v.pruned.has(a)).toBe(true);
  });

  it("at 2 rage (15,000), past every one-card counter, it stays out", () => {
    const { look, of } = board(2);
    const on = look();
    const off = look(false);
    for (const a of [...of("pass"), ...of("gainRage")]) {
      expect(on.pruned.has(a)).toBe(off.pruned.has(a));
      expect(on.rescued.has(a)).toBe(off.rescued.has(a));
    }
  });

  it("in zone 2 a push reaches zone 4, where no battle card of the list can be played: it stays out", () => {
    const { look, of } = board(0, 2);
    const on = look();
    const off = look(false);
    for (const a of [...of("pass"), ...of("gainRage")]) {
      expect(on.pruned.has(a)).toBe(off.pruned.has(a));
      expect(on.rescued.has(a)).toBe(off.rescued.has(a));
    }
  });
});
