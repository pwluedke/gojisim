import {
  type Action,
  advanceToDecision,
  applyAction,
  cloneState,
  type GameState,
  getLegalActions,
  getThreat,
  nextMonsterCandidates,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { add, ofCard, position, real, WRANGLER } from "../testkit/wrangler";
import { wranglerV2Verdict } from "../wranglerPlanV2";

const FEST = "EBP01-015";
const G2026 = "ESD03-005";
const G2023 = "ESD01-006";
const KING = "EBP01-075";

/** The record's monster stack, bottom to top: ranks 1, 2, 3, 3, then the rank 4 Godzilla EBP01-010. */
const STACK = ["EBP01-001", "ESD01-002", "EBP01-008", "EBP01-008", "EBP01-010"];

/**
 * Ian's record, the bot's last turn (#851): its monster in zone 7 topped by a rank 4 Godzilla, a
 * King of the Monsters in its zone 1 at 0 rage (the rage-first rules want 3), and three monster
 * cards in hand: Godzilla (Fest Godzilla) and Godzilla (2026), both rank 4 and stackable (8.5.1),
 * and Godzilla (2023), rank 3. Monster cards go up to rank 4, so a rank 4 monster has no next
 * monster: a counter now loses the game (5.15.1.2.1). `nextMonster` tops the stack at rank 3 with
 * a rank 4 Godzilla in the monster deck instead, and swaps the hand for a stackable rank 3.
 */
function board(nextMonster = false) {
  const hand = nextMonster ? [G2023, G2026] : [FEST, G2026, G2023];
  const { state, p1 } = position(hand, 7, 6, 15);
  const stack = nextMonster ? STACK.slice(0, 3) : STACK;
  p1.invadingMonsterZone = stack.map((n) => add(state, real(n), "P1"));
  p1.monsterDeck = nextMonster ? [add(state, real("EBP01-010"), "P1")] : [];
  p1.zones[1] = [[add(state, real(KING), "P1")]];
  p1.rage = 0;
  const legal = getLegalActions(state, "P1");
  const look = (lastStand = true) => {
    const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, WRANGLER, {
      lastStand,
    });
    return { ...v, pruned: v.pruned ?? new Set<Action>() };
  };
  const card = (a: Action) => ofCard(state, p1, a);
  const of = (t: Action["type"], n?: string) =>
    legal.filter((a) => a.type === t && (n === undefined || card(a) === n));
  return { state, legal, look, of };
}

/** The bot's threat after `line`, played in order from `state` with its deck hidden (emptied). */
function threatAfter(state: GameState, line: Action[][]): number {
  let s = cloneState(state);
  const p1 = s.players[0];
  if (p1) p1.deck = [];
  for (const pick of line) {
    const [first] = pick;
    if (!first) throw new Error("no such action");
    const same = getLegalActions(s, "P1").find(
      (a) =>
        a.type === first.type &&
        "cardInstanceId" in a &&
        "cardInstanceId" in first &&
        a.cardInstanceId === first.cardInstanceId,
    );
    if (!same) throw new Error("not legal now");
    s = advanceToDecision(applyAction(s, same));
  }
  return getThreat(s, "P1");
}

describe("#851 (R-131, Ian's Wrangler mirror, the bot's last turn): with no next monster, the stack that makes the biggest threat comes before raging (5.15.1.2.1, 8.5.1, 3.4.5)", () => {
  it("the record's board, deck hidden: stacking Godzilla (2026) then raging the other two beats raging all three, and beats the Fest stack", () => {
    const { state, of } = board();
    const ragedAll = threatAfter(state, [
      of("gainRage", FEST),
      of("gainRage", G2026),
      of("gainRage", G2023),
    ]);
    const g2026 = threatAfter(state, [
      of("playMonster", G2026),
      of("gainRage", FEST),
      of("gainRage", G2023),
    ]);
    const fest = threatAfter(state, [
      of("playMonster", FEST),
      of("gainRage", G2026),
      of("gainRage", G2023),
    ]);
    // In the record: 52,000 raging all three, against a 54,000 counter; 60,000 with the 2026 stack.
    expect(ragedAll).toBe(52000);
    expect(g2026).toBe(60000);
    expect(fest).toBeLessThan(g2026);
  });

  it("on: the Godzilla (2026) stack is freed; raging and passing are argued against and pruned until it's made", () => {
    const { of, look } = board();
    const v = look();
    const [g2026] = of("playMonster", G2026);
    expect(g2026 && v.rescued.has(g2026)).toBe(true);
    expect(g2026 && v.against.has(g2026)).toBe(false);
    for (const a of [...of("gainRage"), ...of("pass")]) {
      expect(v.against.has(a)).toBe(true);
      expect(v.pruned.has(a)).toBe(true);
    }
    // The weaker stack isn't the one freed.
    for (const a of of("playMonster", FEST))
      expect(v.rescued.has(a)).toBe(false);
  });

  it("after the stack (no stack left), every rage discard is freed and passing waits while one is left", () => {
    const { state, of } = board();
    const [g2026] = of("playMonster", G2026);
    if (!g2026) throw new Error("no stack");
    const s = advanceToDecision(applyAction(state, g2026));
    const legal = getLegalActions(s, "P1");
    expect(legal.some((a) => a.type === "playMonster")).toBe(false);
    const v = wranglerV2Verdict(s, legal, "P1", WRANGLER, WRANGLER, {});
    const rages = legal.filter((a) => a.type === "gainRage");
    expect(rages.length).toBe(2);
    for (const a of rages) expect(v.rescued.has(a)).toBe(true);
    for (const a of legal.filter((x) => x.type === "pass"))
      expect(v.pruned?.has(a)).toBe(true);
  });

  it("off (`wranglerLastStand` 0): the rage-first rules stand, and stacking stays argued against", () => {
    const { of, look } = board();
    const v = look(false);
    for (const a of of("playMonster")) expect(v.against.has(a)).toBe(true);
    for (const a of of("gainRage", G2026)) expect(v.against.has(a)).toBe(false);
  });

  it("with a next monster in the monster deck (a counter doesn't lose yet), the rule stays out", () => {
    const { state, of, look } = board(true);
    const p1 = state.players[0];
    expect(p1 && nextMonsterCandidates(state, p1).length).toBeGreaterThan(0);
    expect(of("playMonster").length).toBeGreaterThan(0);
    const on = look();
    const off = look(false);
    for (const a of [...of("playMonster"), ...of("gainRage"), ...of("pass")]) {
      expect(on.against.has(a)).toBe(off.against.has(a));
      expect(on.rescued.has(a)).toBe(off.rescued.has(a));
    }
  });
});
