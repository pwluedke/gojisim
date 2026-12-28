import {
  type Action,
  advanceToDecision,
  applyAction,
  type GameState,
  getLegalActions,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { cardRulesDead } from "../cardRules";
import { add, position, real } from "../testkit/wrangler";

/**
 * Card rule 58 (#856, R-132, moistmatthew's Bad Bot!): picking targets for its destroy, the bot
 * leaves out the opponent's cards the destroy can't remove now (1.3.3; the destroy just doesn't
 * happen, 5.12.1.2) while one it can remove is left. Super Mechagodzilla EBP03-053 can't be
 * destroyed by its opponent while that opponent's rage is 0.
 */
describe("card rule 58, destroyRemovable (#856)", () => {
  /**
   * P1's King Ghidorah (2026) EBP05-019 invades from zone 3 with 3 [minus-zero] cards in its
   * discard pile and pays its cost: destroy 3 of P2's battle cards (Q2, Q4). P2 has two Super
   * Mechagodzillas and two plain battle cards.
   */
  const firstPick = (rage: number) => {
    const { state, p1, p2 } = position(["ESD01-008"], 3, 3, 10);
    p1.invadingMonsterZone = [add(state, real("EBP05-019"), "P1")];
    p1.rage = rage;
    p1.discard = [0, 1, 2].map(() => add(state, real("EBP05-022"), "P1"));
    p2.zones[1] = [[add(state, real("EBP03-053"), "P2")]];
    p2.zones[2] = [[add(state, real("EBP03-053"), "P2")]];
    p2.zones[6] = [[add(state, real("ESD01-009"), "P2")]];
    p2.zones[7] = [[add(state, real("ESD01-010"), "P2")]];
    const invade = getLegalActions(state, "P1").find(
      (a) => a.type === "invade",
    );
    let s = advanceToDecision(applyAction(state, invade!));
    // The optional cost (10.5.4): yes.
    const yes = getLegalActions(s, "P1").find(
      (a) => a.type === "choose" && a.optionId === "yes",
    );
    s = advanceToDecision(applyAction(s, yes!));
    expect(s.pendingChoice?.kind).toBe("target");
    return s;
  };
  const names = (s: GameState, actions: Iterable<Action>) =>
    [...actions].flatMap((a) => {
      if (a.type !== "choose") return [];
      const o = s.pendingChoice?.options.find((x) => x.id === a.optionId);
      return o?.cardId != null ? [s.cards[o.cardId]!.deckCardNumber] : [];
    });

  it("1.3.3, 5.12.1.2: with your rage at 0, both Super Mechagodzillas are left out while a plain battle card is left to pick", () => {
    let s = firstPick(0);
    let legal = getLegalActions(s, "P1");
    let dead = cardRulesDead(s, legal, "P1");
    expect(names(s, dead).sort()).toEqual(["EBP03-053", "EBP03-053"]);
    expect(
      names(
        s,
        legal.filter((a) => !dead.has(a)),
      ).sort(),
    ).toEqual(["ESD01-009", "ESD01-010"]);
    // Taking the plain ones, the last pick has only the Super Mechagodzillas: none left out.
    for (let i = 0; i < 2; i++) {
      const pick = legal.find((a) => a.type === "choose" && !dead.has(a))!;
      s = advanceToDecision(applyAction(s, pick));
      legal = getLegalActions(s, "P1");
      dead = cardRulesDead(s, legal, "P1");
    }
    expect(names(s, legal).sort()).toEqual(["EBP03-053", "EBP03-053"]);
    expect(names(s, dead)).toEqual([]);
  });

  it("5.12: with your rage above 0 their protection is off, so every target stays", () => {
    const s = firstPick(1);
    const legal = getLegalActions(s, "P1");
    expect(names(s, cardRulesDead(s, legal, "P1"))).toEqual([]);
  });

  it("switch off: every target stays, as before", () => {
    const s = firstPick(0);
    const legal = getLegalActions(s, "P1");
    const dead = cardRulesDead(s, legal, "P1", undefined, {
      destroyRemovable: false,
    });
    expect(names(s, dead)).toEqual([]);
  });
});
