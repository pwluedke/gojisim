import {
  type Action,
  getLegalActions,
  type PlayerState,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead } from "../cardRules";
import { adder, real, STARTERS, toP1Turn } from "../testkit/cards";
import enablersFirst, {
  battleCardsInReach,
  battleCardsInZones,
  battleCountMode,
} from "./enablersFirst";

/**
 * A tester's record fc303439 (moves 66 and 68), rebuilt: P1's turn, both monsters in zone 6. P1
 * has King Caesar (2004) EBP04-057 in zone 1 and holds Godzilla vs. Megaguirus EBP01-064 (two
 * copies with `twoCopies`) and the battle cards in `hand`. P2 has rank 3 battle cards in zones 2
 * and 7, so the weak mode (one rank 4 or lower card) has a target (CR v1.2 10.5.3).
 */
const MEGAGUIRUS = "EBP01-064";
// Monster X ×2 (rank 5) and King Caesar (2004) (rank 3): each can be played with their monster in
// zone 6 (8.2.1).
const HAND = ["EBP03-067", "EBP04-047", "EBP04-057"];

function board({
  onBoard = 1,
  hand = HAND,
  twoCopies = false,
}: { onBoard?: number; hand?: string[]; twoCopies?: boolean } = {}) {
  const add = adder("ef", 987000);
  const state = toP1Turn("enablers-first", STARTERS());
  const [p1, p2] = state.players as [PlayerState, PlayerState];
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    p1.zones[z] = [];
    p2.zones[z] = [];
  }
  // Both monsters in zone 6, as in the record: Godzilla vs. Megaguirus (rank 5) can be activated.
  p1.monsterPosition = 6;
  p2.monsterPosition = 6;
  for (let z = 1; z <= onBoard; z++)
    p1.zones[z as 1] = [[add(state, real("EBP04-057"), "P1")]];
  p2.zones[2] = [[add(state, real("EBP04-057"), "P2")]];
  p2.zones[7] = [[add(state, real("EBP04-057"), "P2")]];
  p1.hand = [
    ...(twoCopies ? [MEGAGUIRUS, MEGAGUIRUS] : [MEGAGUIRUS]),
    ...hand,
  ].map((n) => add(state, real(n), "P1"));
  const legal = getLegalActions(state, "P1");
  const isMegaguirus = (a: Action) =>
    a.type === "activateStrategy" &&
    state.cards[p1.hand.find((c) => c.instanceId === a.cardInstanceId)!.cardId]
      ?.deckCardNumber === MEGAGUIRUS;
  return {
    state,
    p1,
    legal,
    megaguirus: legal.filter(isMegaguirus),
    battle: legal.filter((a) => a.type === "playBattle"),
  };
}

const ctx = (b: ReturnType<typeof board>) => ({
  state: b.state,
  actions: b.legal,
  me: "P1" as const,
  own: undefined,
});

describe("card rule 51 (R-104, #767): play the enablers before the payoff", () => {
  it("reads the stronger mode's condition from the card's data: Godzilla vs. Megaguirus needs 4 battle cards in your zones; Godzilla Landing has no such mode", () => {
    const b = board();
    const mega = b.p1.hand[0]!;
    expect(battleCountMode(b.state, mega)).toBe(4);
    const add = adder("eg", 987900);
    const landing = add(b.state, real("EBP01-030"), "P1");
    expect(battleCountMode(b.state, landing)).toBeNull();
  });

  it("1 battle card down and 3 in hand that can each go into an empty zone: Godzilla vs. Megaguirus waits, and the battle cards stay open (card rule 7 stands down)", () => {
    const b = board();
    // The premise, so the test can't pass on an unplayable position: Megaguirus and all three
    // battle cards are legal, and the three reach empty zones.
    expect(b.megaguirus.length).toBeGreaterThan(0);
    const playable = new Set(
      b.battle.map((a) => a.type === "playBattle" && a.cardInstanceId),
    );
    expect(playable.size).toBe(3);
    expect(battleCardsInZones(b.state, "P1")).toBe(1);
    expect(battleCardsInReach(b.state, b.legal, "P1")).toBe(3);
    expect(new Set(enablersFirst.apply(ctx(b)))).toEqual(new Set(b.megaguirus));
    const dead = cardRulesDead(b.state, b.legal, "P1", undefined, {});
    for (const a of b.megaguirus) expect(dead.has(a)).toBe(true);
    // Some battle card play into an empty zone is left for the search (rule 7 didn't take over).
    expect(
      b.battle.some(
        (a) =>
          a.type === "playBattle" &&
          b.p1.zones[a.zone].length === 0 &&
          !dead.has(a),
      ),
    ).toBe(true);
  });

  it("a second copy waits the same way", () => {
    const b = board({ twoCopies: true });
    const cards = new Set(
      b.megaguirus.map(
        (a) => a.type === "activateStrategy" && a.cardInstanceId,
      ),
    );
    expect(cards.size).toBe(2);
    expect(new Set(enablersFirst.apply(ctx(b)))).toEqual(new Set(b.megaguirus));
  });

  it("with 4 battle cards already down, the stronger mode is open: nothing waits", () => {
    const b = board({ onBoard: 4 });
    expect(battleCardsInZones(b.state, "P1")).toBe(4);
    expect(b.megaguirus.length).toBeGreaterThan(0);
    expect([...enablersFirst.apply(ctx(b))]).toEqual([]);
  });

  it("when the hand can't reach 4 this turn (1 down, 2 battle cards in hand), the weak mode is all there is: nothing waits", () => {
    const b = board({ hand: HAND.slice(0, 2) });
    expect(battleCardsInReach(b.state, b.legal, "P1")).toBe(2);
    expect([...enablersFirst.apply(ctx(b))]).toEqual([]);
  });

  it("a card played on top of one of yours adds none: with one empty zone left, 1 more is in reach", () => {
    const b = board({ onBoard: 7 });
    expect(battleCardsInZones(b.state, "P1")).toBe(7);
    expect(battleCardsInReach(b.state, b.legal, "P1")).toBe(1);
  });

  it("the switch `enablersFirst` off: Godzilla vs. Megaguirus isn't held by it", () => {
    const b = board();
    const off = cardRulesDead(b.state, b.legal, "P1", undefined, {
      enablersFirst: false,
    });
    const on = cardRulesDead(b.state, b.legal, "P1", undefined, {});
    expect(b.megaguirus.every((a) => on.has(a))).toBe(true);
    expect(b.megaguirus.some((a) => !off.has(a))).toBe(true);
  });
});
