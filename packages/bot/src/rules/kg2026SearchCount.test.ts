import {
  advanceToDecision,
  applyAction,
  getLegalActions,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead } from "../cardRules";
import { add, DECKS, real } from "../testkit/cardRules";
import { toP1Turn } from "../testkit/cards";

/** King Ghidorah (1964) EBP02-045, rank II: a non-rank-23 King Ghidorah card. */
const KG_1964 = "EBP02-045";
const MECHA_KING = "EBP02-068";

/**
 * A made-up board: P1 (the bot) with King Ghidorah (1991) EBP02-048 (rank II) as its monster plays
 * King Ghidorah (2026) EBP05-014 on top (same rank and trait, 8.5.1); its deck holds a 23dorah and a King Ghidorah (1964). The
 * [enter] search's answer is the decision (5.8).
 */
function searchAt(theirZone: 3 | 5 | 6, deck = [MECHA_KING, KG_1964]) {
  const state = toP1Turn("kg2026-search", DECKS);
  const [p1, p2] = state.players;
  p1!.invadingMonsterZone = [add(state, real("EBP02-048"), "P1")];
  p1!.monsterPosition = 2;
  p1!.hand = [add(state, real("EBP05-014"), "P1")];
  p1!.deck = [
    ...deck.map((n) => add(state, real(n), "P1")),
    ...p1!.deck.slice(0, 10),
  ];
  p2!.monsterPosition = theirZone;
  const play = getLegalActions(state, "P1").find(
    (a) => a.type === "playMonster",
  );
  expect(play).toBeDefined();
  const s = advanceToDecision(applyAction(state, play!));
  expect(s.pendingChoice?.kind).toBe("target");
  const legal = getLegalActions(s, "P1");
  const number = (a: (typeof legal)[number]) =>
    a.type === "choose"
      ? (s.cards[
          s.pendingChoice!.options.find((o) => o.id === a.optionId)?.cardId ??
            -1
        ]?.deckCardNumber ?? a.optionId)
      : a.type;
  const dead = (on = true) =>
    cardRulesDead(s, legal, "P1", undefined, {
      kg2026SearchCount: on,
    } as Parameters<typeof cardRulesDead>[4]);
  return { s, legal, number, dead };
}

const removed = (b: ReturnType<typeof searchAt>, on = true) => {
  const d = b.dead(on);
  return b.legal.filter((a) => d.has(a)).map(b.number);
};

describe("#811 card rule 56: King Ghidorah (2026)'s search lowers 23dorah's rank when their monster races (8.2.1, 4.4.5.4)", () => {
  it("their monster in zone 6, 23dorah in the deck: a rank 23 card and finding nothing are removed, King Ghidorah (1964) stays", () => {
    const b = searchAt(6);
    const out = removed(b);
    expect(out).toContain(MECHA_KING);
    expect(out).toContain("done");
    expect(out).not.toContain(KG_1964);
    // Switch off: today's answers.
    expect(removed(b, false)).not.toContain(MECHA_KING);
  });

  it("their monster in zone 3 (no race): nothing changes", () => {
    const b = searchAt(3);
    expect(removed(b)).toEqual(removed(b, false));
  });

  it("no 23dorah in hand or deck: nothing changes", () => {
    const b = searchAt(5, [KG_1964, "EBP02-045"]);
    expect(removed(b)).toEqual(removed(b, false));
  });
});
