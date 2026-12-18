import type { CardAbilities } from "@gojisim/cards";
import { describe, expect, it, onTestFinished } from "vitest";
import { checkInvariants, getPlayerView } from "../src";
import { setTestAbilities } from "../src/testing";
import { activate, setup } from "./fixtures/play";
import { inHand } from "./fixtures/real";
import { battleCard, strategyCard } from "./fixtures/state";

/*
 * Dec 18 Set 5 crash sweep: ESD04-001 Destoroyah Larva form's end-phase pick ("put 1 battle card
 * from your hand on the bottom of your deck") was a public choice, so the opponent's view listed
 * the hand's instance ids and card ids. A pick that offers hand, deck or monster deck cards is
 * now private (4.9.2: a hand is hidden from the opponent).
 */
describe("picks from a hidden area are private choices (4.6.2, 4.8.2, 4.9.2)", () => {
  it("4.9.2: putting 1 of 2 battle cards from your hand on your deck: only you see the options; the leak invariant holds", () => {
    const { state, me, opp } = setup(4);
    const source = strategyCard({ rank: 1 });
    const list: CardAbilities["abilities"] = [
      {
        kind: "triggered",
        id: "hand-bottom",
        trigger: { on: "placedInStrategyZone" },
        effects: [
          {
            effect: "putOnDeck",
            target: { owner: "you", area: "hand", type: "Battle" },
            where: "bottom",
            count: { exact: 1 },
          },
        ],
      },
    ];
    setTestAbilities(source.deckCardNumber, {
      deckCardNumber: source.deckCardNumber,
      status: "implemented",
      abilities: list,
    });
    onTestFinished(() => setTestAbilities(source.deckCardNumber, null));
    me.hand = [];
    inHand(state, me, battleCard({ rank: 1 }));
    inHand(state, me, battleCard({ rank: 2 }));
    const card = inHand(state, me, source);
    const s = activate(state, me, card);
    expect(s.pendingChoice?.kind).toBe("target");
    expect(s.pendingChoice?.player).toBe(me.id);
    expect(s.pendingChoice?.private).toBe(true);
    expect(getPlayerView(s, opp.id).pendingChoice?.options).toBeNull();
    expect(getPlayerView(s, me.id).pendingChoice?.options).toHaveLength(2);
    // The leak invariant (the test empties the hand, so the card count isn't checked here).
    expect(checkInvariants(s).filter((p) => p.includes("leaks"))).toEqual([]);
  });
});
