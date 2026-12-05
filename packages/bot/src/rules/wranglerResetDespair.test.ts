import {
  type Action,
  getLegalActions,
  type PlayerState,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead } from "../cardRules";
import { playOut } from "../mxPlan";
import { add, ofCard, position, real, WRANGLER } from "../testkit/wrangler";
import { wranglerV2Verdict } from "../wranglerPlanV2";

const DESPAIR = "EBP02-018";
const GAM = "EBP01-073";
const KING = "EBP01-075";
const G2023 = "ESD01-006";

/**
 * P1 (the bot, Wrangler) in zone 4 at 4 rage, with a King in its zone 1 and Godzilla Against
 * Mechagodzilla EBP01-073 in its zone 2 (no monster card under it), monster cards in its discard; P2 at `oppRage` with
 * Godzilla, King of the Monsters EBP01-075 in its zones 1 and 2 (3 rage keeps them from being
 * destroyed). P1 holds Despair and `hand`.
 */
function board(oppRage: number, hand: string[] = [G2023]) {
  const { state, p1, p2 } = position([DESPAIR, ...hand], 4, 6, 13);
  // As in the record: 4 rage and a King of its own in zone 1 (the plan needs no more rage).
  p1.rage = 4;
  p1.zones[1] = [[add(state, real(KING), "P1")]];
  p1.zones[2] = [[add(state, real(GAM), "P1")]];
  p1.discard = ["EBP01-002", "EBP01-002", "EBP01-002"].map((n) =>
    add(state, real(n), "P1"),
  );
  p2.rage = oppRage;
  p2.zones[1] = [[add(state, real(KING), "P2")]];
  p2.zones[2] = [[add(state, real(KING), "P2")]];
  const legal = getLegalActions(state, "P1");
  const verdict = (on: boolean) =>
    wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
      resetDespair: on,
    });
  return {
    state,
    p1: p1 as PlayerState,
    p2: p2 as PlayerState,
    legal,
    verdict,
  };
}

const despairs = (b: ReturnType<typeof board>, legal: readonly Action[]) =>
  legal.filter(
    (a) =>
      a.type === "activateStrategy" && ofCard(b.state, b.p1, a) === DESPAIR,
  );

describe("#322 (a tester's record 63637e58 move 59): invade so Godzilla Against Mechagodzilla resets their rage, then Despair", () => {
  it("with their 3 rage protecting the Kings, the invasion that resets it is freed, and Despair then has a live target", () => {
    const b = board(3);
    // The premise: Despair can't hit now (card rule 22 removes it)…
    const now = despairs(b, b.legal);
    expect(now.length).toBeGreaterThan(0);
    const dead = cardRulesDead(b.state, b.legal, "P1");
    expect(now.every((a) => dead.has(a))).toBe(true);
    // …and invading paying Godzilla (2023) resets their rage to 0, after which Despair is live.
    const invade = b.legal.find(
      (a) => a.type === "invade" && ofCard(b.state, b.p1, a) === G2023,
    )!;
    expect(invade).toBeDefined();
    const after = playOut(b.state, invade)!;
    expect(after.players[1]?.rage).toBe(0);
    const afterLegal = getLegalActions(after, "P1");
    const afterDead = cardRulesDead(after, afterLegal, "P1");
    const p1After = after.players[0] as PlayerState;
    expect(
      afterLegal.some(
        (a) =>
          a.type === "activateStrategy" &&
          ofCard(after, p1After, a) === DESPAIR &&
          !afterDead.has(a),
      ),
    ).toBe(true);
    const on = b.verdict(true);
    expect(on.rescued.has(invade)).toBe(true);
    expect(on.against.has(invade)).toBe(false);
    // `wranglerResetDespair` off: the plan holds that invasion ("don't race").
    const off = b.verdict(false);
    expect(off.rescued.has(invade)).toBe(false);
    expect(off.against.has(invade)).toBe(true);
    // The rule leaves an invasion paid with Despair as the plan has it (the line needs Despair).
    for (const a of b.legal)
      if (a.type === "invade" && ofCard(b.state, b.p1, a) === DESPAIR) {
        expect(on.rescued.has(a)).toBe(off.rescued.has(a));
        expect(on.against.has(a)).toBe(off.against.has(a));
      }
  });

  it("with Despair already able to hit (their rage 2: the Kings aren't protected), nothing is freed", () => {
    const b = board(2);
    const on = b.verdict(true);
    const off = b.verdict(false);
    for (const a of b.legal)
      if (a.type === "invade")
        expect(on.rescued.has(a)).toBe(off.rescued.has(a));
  });
});
