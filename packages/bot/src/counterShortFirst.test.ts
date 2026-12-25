import {
  advanceToDecision,
  applyAction,
  getLegalActions,
  type Action,
  type GameState,
  type PlayerState,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead, forcedPlays } from "./cardRules";
import { counters } from "./rules";
import { add, DECKS, real } from "./testkit/cardRules";
import { toP1Turn } from "./testkit/cards";

const KG_1998 = "EBP03-063";
const MECHA_KING = "EBP02-068";
const GODZILLA_VS_KG = "EBP02-071";

/**
 * #829 (R-123, a tester's Bad Bot! vs the Level 100 Ghidorat deck, Dec 24; a made-up board):
 * King Ghidorah (1998) into another zone, then Mecha-King Ghidorah into zone 3, makes the counter
 * this turn (7.4.2). Card rule 7's deep look (five plays, depth first, one budget) spent the
 * budget on the strategy card's choices first and found no way, so King Ghidorah (1998) went into
 * zone 3. `counterShortFirst` looks for two-play ways first, with a budget of their own.
 */
describe("#829 counterShortFirst", () => {
  const build = () => {
    const state = toP1Turn("short-first", DECKS);
    const [p1, p2] = state.players as [PlayerState, PlayerState];
    state.turn = 9;
    state.turnFlags = { invasionUsed: true, monsterPlayed: false };
    p1.invadingMonsterZone = [
      "EBP02-047",
      "EBP02-048",
      "EBP02-048",
      "EBP02-046",
      "EBP02-046",
      "EBP02-046",
    ].map((n) => add(state, real(n), "P1"));
    p1.monsterPosition = 6;
    for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
      p1.zones[z] = [];
      p2.zones[z] = [];
    }
    for (const zone of p1.strategyZones) zone.length = 0;
    p1.zones[1] = [[add(state, real("EBP01-073"), "P1")]];
    p1.zones[7] = [[add(state, real(KG_1998), "P1")]];
    p1.zones[8] = [[add(state, real(KG_1998), "P1")]];
    p1.hand = [
      GODZILLA_VS_KG,
      KG_1998,
      "EBP02-058",
      MECHA_KING,
      "EBP02-051",
    ].map((n) => add(state, real(n), "P1"));
    p1.discard = [
      ...[
        "EBP02-049",
        "EBP02-045",
        "EBP02-066",
        "ESD05-001",
        "EBP02-058",
      ].flatMap((n) => [
        add(state, real(n), "P1"),
        add(state, real(n), "P1"),
        add(state, real(n), "P1"),
        add(state, real(n), "P1"),
      ]),
    ];
    p2.invadingMonsterZone = ["ESD01-002", "EBP01-001"].map((n) =>
      add(state, real(n), "P2"),
    );
    p2.monsterPosition = 8;
    p2.rage = 6;
    for (const z of [1, 2, 5] as const)
      p2.zones[z] = [[add(state, real("EBP01-075"), "P2")]];
    return state;
  };
  const step = (s: GameState, a: Action) =>
    advanceToDecision(applyAction(s, a));
  const card = (s: GameState, a: Action) => {
    const p = s.players.find((x) => x.id === "P1")!;
    const c =
      "cardInstanceId" in a
        ? p.hand.find((h) => h.instanceId === a.cardInstanceId)
        : undefined;
    return c ? s.cards[c.cardId]?.deckCardNumber : undefined;
  };
  const play = (s: GameState, n: string, zone: number) =>
    getLegalActions(s, "P1").find(
      (a) => a.type === "playBattle" && card(s, a) === n && a.zone === zone,
    )!;

  it("7.4.2: two plays make the counter, but the deep look alone (switch off) finds no way: its budget goes to the strategy card's choices first", () => {
    const s = build();
    expect(counters(s, "P1")).toBe(false);
    const s2 = step(s, play(s, KG_1998, 2));
    expect(counters(step(s2, play(s2, MECHA_KING, 3)), "P1")).toBe(true);
    const legal = getLegalActions(s, "P1");
    // The strategy card comes first in the list.
    expect(legal[0]?.type).toBe("activateStrategy");
    expect(
      forcedPlays(s, legal, "P1", {
        counterShortFirst: false,
        counterWayMemory: false,
      }).size,
    ).toBe(0);
  });

  it("switch on: the two-play ways' first plays are forced, each a play from the counter; the strategy card and pass wait", () => {
    const s = build();
    const legal = getLegalActions(s, "P1");
    const forced = forcedPlays(s, legal, "P1", {});
    expect(forced.size).toBeGreaterThan(0);
    for (const a of forced) {
      const t = step(s, a);
      const next = getLegalActions(t, "P1").some((b) => {
        try {
          const u = step(t, b);
          return !u.pendingChoice && counters(u, "P1");
        } catch {
          return false;
        }
      });
      expect(next).toBe(true);
    }
    const dead = cardRulesDead(s, legal, "P1");
    expect(dead.has(legal.find((a) => a.type === "pass")!)).toBe(true);
    for (const a of legal.filter((x) => x.type === "activateStrategy"))
      expect(dead.has(a)).toBe(true);
  });
});
