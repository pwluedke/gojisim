import {
  type Action,
  advanceToDecision,
  applyAction,
  counterPowerOf,
  type GameState,
  getLegalActions,
  getThreat,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead } from "../cardRules";
import { add, ofCard, position, real } from "../testkit/wrangler";

const BITE = "EPR-005";
const KING = "EBP01-075";
const AGAINST_MG = "EBP01-073";
const G2004 = "EBP01-008";

/**
 * Ian's Wrangler mirror (#850, game 78d2a579 turn 13), rebuilt: P1 (the bot) has its monster in
 * zone 5 (a rank 3 Godzilla (2004) on top) at 0 rage, and holds three Godzilla's Bite EPR-005,
 * Godzilla Against Mechagodzilla, King of the Monsters and Godzilla (2004), with 8 monster cards in
 * its discard pile. P2's monster is in
 * zone 8 at 2 rage (threat 15,000) with a King of the Monsters in each of its zones 1 and 2. The
 * bot's zone 5 shares a column with their zone 1, zone 7 with their zone 2 (4.4.5.4), so Bite has
 * one target now and the second one after an invasion that takes the monster two zones on.
 */
function board(rage = 2) {
  const { state, p1, p2 } = position(
    [AGAINST_MG, BITE, KING, BITE, BITE, G2004],
    5,
    8,
    13,
  );
  p1.invadingMonsterZone = ["EBP01-001", "ESD01-002", G2004].map((n) =>
    add(state, real(n), "P1"),
  );
  p1.monsterDeck = [add(state, real("EBP01-010"), "P1")];
  // Against Mechagodzilla needs 8 or more monster cards in the discard pile (8.2).
  p1.discard = Array.from({ length: 8 }, () => add(state, real(G2004), "P1"));
  p1.rage = 0;
  p2.invadingMonsterZone = [add(state, real("EBP01-001"), "P2")];
  p2.rage = rage;
  p2.zones[1] = [[add(state, real(KING), "P2")]];
  p2.zones[2] = [[add(state, real(KING), "P2")]];
  return { state, p1 };
}

const alive = (state: GameState, removeMoveRemove = true) => {
  const legal = getLegalActions(state, "P1");
  const dead = cardRulesDead(state, legal, "P1", undefined, {
    removeMoveRemove,
  });
  return { legal, live: legal.filter((a) => !dead.has(a)) };
};

const card = (state: GameState, a: Action) =>
  ofCard(state, state.players[0]!, a);

/** Plays the first legal action of `type` (with that card), resolving P1's choices on the first option. */
function play(
  state: GameState,
  type: Action["type"],
  n?: string,
  zone?: number,
): GameState {
  const a = getLegalActions(state, "P1").find(
    (x) =>
      x.type === type &&
      (n === undefined || card(state, x) === n) &&
      (zone === undefined || ("zone" in x && x.zone === zone)),
  );
  if (!a) throw new Error(`no ${type} ${n ?? ""}`);
  let s = advanceToDecision(applyAction(state, a));
  while (s.pendingChoice?.player === "P1") {
    const [c] = getLegalActions(s, "P1");
    if (!c) break;
    s = advanceToDecision(applyAction(s, c));
  }
  return s;
}

const kings = (state: GameState) =>
  Object.values(state.players[1]!.zones).flat().length;

describe("card rule 57 (#850, R-130): remove, move, remove while the counter still holds (4.4.5.4, 7.4.3)", () => {
  it("with a target in its column and the counter reachable after, Bite goes first: card rule 7's counter plays wait", () => {
    const { state } = board();
    const { live } = alive(state);
    expect(live.some((a) => a.type === "activateStrategy")).toBe(true);
    expect(live.every((a) => a.type === "activateStrategy")).toBe(true);
  });

  it("after the first Bite, the invasion that lines up the second King goes first (paid with Godzilla (2004)); then Bite again", () => {
    const { state } = board();
    const bitten = play(state, "activateStrategy", BITE);
    expect(kings(bitten)).toBe(1);
    const { live } = alive(bitten);
    expect(
      live.some((a) => a.type === "invade" && card(bitten, a) === G2004),
    ).toBe(true);
    expect(live.every((a) => a.type === "invade")).toBe(true);
    const moved = play(bitten, "invade", G2004);
    expect(moved.players[0]!.monsterPosition).toBe(7);
    expect(alive(moved).live.every((a) => a.type === "activateStrategy")).toBe(
      true,
    );
  });

  it("played through, both Kings are gone and the counter is still made (15,000 against 15,000)", () => {
    const { state } = board();
    let s = play(state, "activateStrategy", BITE);
    s = play(s, "invade", G2004);
    s = play(s, "activateStrategy", BITE);
    expect(kings(s)).toBe(0);
    // Rule 57 is done (no target left); card rule 7 takes the way to the counter again.
    const { live } = alive(s);
    expect(live.some((a) => a.type === "playBattle")).toBe(true);
    expect(live.some((a) => a.type === "activateStrategy")).toBe(false);
    s = play(s, "playBattle", AGAINST_MG, 1);
    s = play(s, "playBattle", KING, 2);
    expect(counterPowerOf(s, s.players[0]!)).toBeGreaterThanOrEqual(
      getThreat(s, "P2"),
    );
  });

  it("off (`removeMoveRemove` 0), card rule 7 removes the Bites as before", () => {
    const { state } = board();
    const { live } = alive(state, false);
    expect(live.some((a) => a.type === "activateStrategy")).toBe(false);
  });

  it("with no way to the counter this turn (their threat out of reach), it changes nothing", () => {
    const { state } = board(9);
    const on = alive(state).live;
    const off = alive(state, false).live;
    expect(on).toEqual(off);
  });
});
