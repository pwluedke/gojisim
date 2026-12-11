import { describe, expect, it, onTestFinished } from "vitest";
import type { ZoneNumber } from "../src";
import { counterMonster } from "../src/counter";
import { checkTiming } from "../src/rules";
import { setTestAbilities } from "../src/testing";
import { self, settle, setup } from "./fixtures/play";
import { addCard, battleCard, monsterCard } from "./fixtures/state";

/*
 * A countered trigger that binds the zone the monster was countered in (5.15.1, before it moves
 * behind, 5.15.1.1), on a made-up monster: it plays Crystals in that zone.
 */
describe("countered with zoneAs: the zone it occupied when countered", () => {
  it("countered in zone 7: the monster moves to 4 (5.15.1.1) and Crystals is played in 7", () => {
    const { state, me } = setup(7);
    const card = monsterCard(1, { id: 971001 });
    setTestAbilities(card.deckCardNumber, {
      deckCardNumber: card.deckCardNumber,
      status: "implemented",
      abilities: [
        {
          kind: "triggered",
          id: "countered-token",
          trigger: { on: "countered", whose: "this", zoneAs: "was" },
          effects: [
            {
              effect: "createToken",
              name: "Crystals",
              zones: { relation: "sameNumberAs", of: { bound: "was" } },
            },
          ],
        },
      ],
    });
    onTestFinished(() => setTestAbilities(card.deckCardNumber, null));
    me.invadingMonsterZone = [addCard(state, card, me.id)];
    counterMonster(state, me);
    // Its ability resolves at the next check timing (10.6.2).
    checkTiming(state, "7.4.4");
    const after = settle(state);
    expect(self(after, me).monsterPosition).toBe(4);
    const crystals = ([1, 2, 3, 4, 5, 6, 7, 8] as ZoneNumber[]).filter((z) =>
      self(after, me).zones[z].some((stack) =>
        stack.some((c) => after.cards[c.cardId]?.name === "Crystals"),
      ),
    );
    expect(crystals).toEqual([7]);
  });

  /** Countered in zone 7 with a battle card already there, the token effect `emptyOnly` or not. */
  const withCardThere = (emptyOnly: boolean) => {
    const { state, me } = setup(7);
    const card = monsterCard(1, { id: 971002 });
    setTestAbilities(card.deckCardNumber, {
      deckCardNumber: card.deckCardNumber,
      status: "implemented",
      abilities: [
        {
          kind: "triggered",
          id: "countered-token",
          trigger: { on: "countered", whose: "this", zoneAs: "was" },
          effects: [
            {
              effect: "createToken",
              name: "Crystals",
              zones: { relation: "sameNumberAs", of: { bound: "was" } },
              ...(emptyOnly ? { emptyOnly: true as const } : {}),
            },
          ],
        },
      ],
    });
    onTestFinished(() => setTestAbilities(card.deckCardNumber, null));
    me.invadingMonsterZone = [addCard(state, card, me.id)];
    const held = addCard(state, battleCard({ id: 971003 }), me.id);
    me.zones[7] = [[held]];
    counterMonster(state, me);
    checkTiming(state, "7.4.4");
    const after = settle(state);
    const zone7 = self(after, me).zones[7].flat();
    return {
      crystals: zone7.some((c) => after.cards[c.cardId]?.name === "Crystals"),
      kept: zone7.some((c) => c.instanceId === held.instanceId),
      prompt: after.pendingChoice,
    };
  };

  it("Paul (Dec 11): with `emptyOnly`, a named zone holding a card isn't legal: no token, no prompt, and the card stays (no 11.5 destroy)", () => {
    const r = withCardThere(true);
    expect(r.crystals).toBe(false);
    expect(r.kept).toBe(true);
    expect(r.prompt).toBeNull();
  });

  it("#249: without it, the token still goes into the occupied zone, as before", () => {
    expect(withCardThere(false).crystals).toBe(true);
  });
});
