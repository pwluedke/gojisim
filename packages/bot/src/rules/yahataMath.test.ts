import {
  type Action,
  counterPowerOf,
  getLegalActions,
  getThreat,
  type PlayerState,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead } from "../cardRules";
import { playOut } from "../counterReach";
import { adder, real, STARTERS, toP1Turn } from "../testkit/cards";
import yahataMath, { YAHATA, yahataCounters, yahataWins } from "./yahataMath";

const KG_2024 = "EBP01-074";
const GRAVITY_BEAM = "EBP05-062";
const BLOCKER = "EBP04-057"; // King Caesar (2004), rank 3

/**
 * P1's turn, P1's monster in its zone 8 (so rank 8 Operation Yahata can be activated, CR v1.2
 * 8.3.1), P2's monster in its zone 3 with `rage`, and a P2 battle card in its zone 8 (a zone 8
 * blocker). `invaded`: P1 has used the turn's invasion (Combo 3b: invade into zone 8 first).
 */
function board({
  hand,
  invaded,
  rage = 4,
}: {
  hand: string[];
  invaded: boolean;
  rage?: number;
}) {
  const add = adder("yh", 988000);
  const state = toP1Turn("yahata-math", STARTERS());
  const [p1, p2] = state.players as [PlayerState, PlayerState];
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    p1.zones[z] = [];
    p2.zones[z] = [];
  }
  for (const zone of p1.strategyZones) zone.length = 0;
  p1.monsterPosition = 8;
  p2.monsterPosition = 3;
  p2.rage = rage;
  p2.zones[8] = [[add(state, real(BLOCKER), "P2")]];
  p1.hand = [YAHATA, ...hand].map((n) => add(state, real(n), "P1"));
  state.turnFlags.invasionUsed = invaded;
  const legal = getLegalActions(state, "P1");
  const yahata = legal.filter(
    (a) =>
      a.type === "activateStrategy" &&
      state.cards[
        p1.hand.find((c) => c.instanceId === a.cardInstanceId)!.cardId
      ]?.deckCardNumber === YAHATA,
  );
  return { state, p1, p2, legal, yahata };
}

const ctx = (b: ReturnType<typeof board>) => ({
  state: b.state,
  actions: b.legal,
  me: "P1" as const,
  own: undefined,
});

const held = (b: ReturnType<typeof board>) =>
  new Set<Action>(yahataMath.apply(ctx(b)) ?? []);

describe("card rule 52: Operation Yahata only with the math done (Paul, Dec 22)", () => {
  it("8.3.1, 5.13.1.2, 11.3: invasion unused, Yahata crushes their zone 8 blocker on the way to zone 8, and the invasion wins: Yahata stays open (a)", () => {
    // A card to discard for the invasion (8.6).
    const b = board({ hand: [BLOCKER], invaded: false });
    expect(b.yahata.length).toBeGreaterThan(0);
    const after = playOut(b.state, b.yahata[0]!, "P1")!;
    // 5.13.1.2: their monster advanced to zone 8; 11.3: their zone 8 battle card was crushed.
    expect(after.players[1]!.monsterPosition).toBe(8);
    expect(after.players[1]!.zones[8]).toHaveLength(0);
    expect(yahataWins(after, "P1")).toBe(true);
    expect(held(b).size).toBe(0);
    // Card rule 10 (no advance without a counter or block to follow) leaves Yahata to this rule.
    const dead = cardRulesDead(b.state, b.legal, "P1", undefined, {});
    for (const a of b.yahata) expect(dead.has(a)).toBe(false);
  });

  it("8.2.1, 7.4.3, 5.15.1.1: invasion used, but after Yahata King Ghidorah (2024) is legal (their monster in zone 8) and Gravity Beam makes it 28,000 against their halved rage: the counter is certain, Yahata stays open (b)", () => {
    const b = board({ hand: [KG_2024, GRAVITY_BEAM], invaded: true });
    expect(b.yahata.length).toBeGreaterThan(0);
    // The premise: no win now (the invasion is used), and no counter before Yahata.
    expect(getThreat(b.state, "P2")).toBeGreaterThan(
      counterPowerOf(b.state, b.p1),
    );
    const after = playOut(b.state, b.yahata[0]!, "P1")!;
    expect(yahataWins(after, "P1")).toBe(false);
    // King Ghidorah (2024) at 8,000 alone doesn't make it: the 28,000 with Gravity Beam does.
    const threat = getThreat(b.state, "P2");
    expect(threat).toBeGreaterThan(8000);
    expect(yahataCounters(after, "P1")).toBe(true);
    expect(held(b).size).toBe(0);
  });

  it("5.15.1.1: invasion used and no Gravity Beam: King Ghidorah (2024) at 8,000 can't counter them, so Yahata is held (hold)", () => {
    const b = board({ hand: [KG_2024], invaded: true });
    expect(b.yahata.length).toBeGreaterThan(0);
    const after = playOut(b.state, b.yahata[0]!, "P1")!;
    expect(yahataWins(after, "P1")).toBe(false);
    expect(yahataCounters(after, "P1")).toBe(false);
    expect(held(b)).toEqual(new Set(b.yahata));
  });

  it("hold: with nothing to follow, invasion used, Yahata is held; it can still be discarded to invade another turn", () => {
    const b = board({ hand: [], invaded: true });
    expect(held(b)).toEqual(new Set(b.yahata));
  });

  it("the bot's dead-move list drops Yahata in the hold case and keeps it in the certain-counter case", () => {
    const hold = board({ hand: [KG_2024], invaded: true });
    const dead = cardRulesDead(hold.state, hold.legal, "P1", undefined, {});
    for (const a of hold.yahata) expect(dead.has(a)).toBe(true);
    const sure = board({ hand: [KG_2024, GRAVITY_BEAM], invaded: true });
    const kept = cardRulesDead(sure.state, sure.legal, "P1", undefined, {});
    for (const a of sure.yahata) expect(kept.has(a)).toBe(false);
  });

  it("the switch `yahataMath` off: card rule 10 judges Yahata as before, so the win-now line (a) is left out again", () => {
    const b = board({ hand: [BLOCKER], invaded: false });
    const on = cardRulesDead(b.state, b.legal, "P1", undefined, {});
    const off = cardRulesDead(b.state, b.legal, "P1", undefined, {
      yahataMath: false,
    });
    for (const a of b.yahata) expect(on.has(a)).toBe(false);
    for (const a of b.yahata) expect(off.has(a)).toBe(true);
  });
});
