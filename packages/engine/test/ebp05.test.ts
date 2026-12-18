import type { Card } from "@gojisim/cards";
import { describe, expect, it } from "vitest";
import {
  type CardInstance,
  type GameState,
  getCounterPower,
  getLegalActions,
  handPlayRankOver,
  type PlayerState,
} from "../src";
import { inDiscard, inHand, monster, place, real } from "./fixtures/real";
import {
  activate,
  gainRage,
  godzilla,
  invade,
  invader,
  opponentOf,
  opponentsTurn,
  play,
  playMonster,
  self,
  settle,
  setup,
} from "./fixtures/play";
import { battleCard, monsterCard, strategyCard } from "./fixtures/state";

// Dec 18, 2026: Set 5 (EBP05 "Overlord Zero"), batch 1: the cards that fit the archetypes testers
// play (KG 23dorah, Red Rage / Red Counter, Gigan). One test or more per card, named with its rules.

const kgBattle = (rank: number, id?: number) =>
  battleCard({
    ...(id ? { id } : {}),
    rank,
    traits: ["King Ghidorah"],
    colors: ["Green"],
  });

const canPlay = (state: GameState, player: PlayerState, card: CardInstance) =>
  getLegalActions(state, player.id).some(
    (a) => a.type === "playBattle" && a.cardInstanceId === card.instanceId,
  );

const canActivate = (
  state: GameState,
  player: PlayerState,
  card: CardInstance,
) =>
  getLegalActions(state, player.id).some(
    (a) =>
      a.type === "activateStrategy" && a.cardInstanceId === card.instanceId,
  );

const zoneIds = (player: PlayerState, state: GameState) =>
  Object.values(player.zones)
    .flat()
    .map((stack) => state.cards[stack.at(-1)?.cardId ?? -1]?.deckCardNumber);

describe("EBP05 batch 1: KG 23dorah", () => {
  it("EBP05-049 8.2.1: 2 ranks lower per non-rank 23 King Ghidorah card in your discard pile", () => {
    const { state, me, opp } = setup();
    opp.monsterPosition = 3;
    const card = inHand(state, me, real("EBP05-049"));
    // Rank 23, none in the discard pile: 20 over zone 3.
    expect(handPlayRankOver(state, me.id, card.instanceId)).toBe(20);
    for (let i = 0; i < 9; i++) inDiscard(state, me, kgBattle(4));
    expect(handPlayRankOver(state, me.id, card.instanceId)).toBe(2);
    expect(canPlay(state, me, card)).toBe(false);
    // A rank 23 King Ghidorah card doesn't count.
    inDiscard(state, me, monsterCard(23, { traits: ["King Ghidorah"] }));
    expect(handPlayRankOver(state, me.id, card.instanceId)).toBe(2);
    inDiscard(state, me, kgBattle(2));
    expect(canPlay(state, me, card)).toBe(true);
  });

  it("EBP05-049 12.4 (Awakening 6): +5,000 counter power while your monster is in zone 6 or beyond", () => {
    const counter = (position: 5 | 6) => {
      const { state, me } = setup(position);
      return getCounterPower(state, place(state, me, real("EBP05-049"), 1));
    };
    expect(counter(5)).toBe(7000);
    expect(counter(6)).toBe(12000);
  });

  it("EBP05-061 5.11.1: plays a King Ghidorah battle card from your discard pile whose rank is at most your monster's zone number", () => {
    const run = (ranks: number[]) => {
      const { state, me } = setup(4);
      for (const r of ranks) inDiscard(state, me, kgBattle(r, 975100 + r));
      const after = settle(
        activate(state, me, inHand(state, me, real("EBP05-061"))),
      );
      return Object.values(self(after, me).zones)
        .flat()
        .map((stack) => stack.at(-1)?.cardId);
    };
    // Rank 4 with your monster in zone 4: played. Rank 5: not.
    expect(run([5, 4])).toEqual([975104]);
    expect(run([5])).toEqual([]);
  });

  it("EBP05-041 12.4 (Awakening 4), 4.4.5.2: your green battle cards in zones adjacent to it get +3,000", () => {
    const run = (position: 3 | 4) => {
      const { state, me } = setup(position);
      place(state, me, real("EBP05-041"), 7);
      // Zone 7's adjacent zones are 4, 6 and 8 (4.4.5.2).
      const green6 = place(state, me, kgBattle(2), 6);
      const red8 = place(state, me, battleCard({ colors: ["Red"] }), 8);
      const green1 = place(state, me, kgBattle(2), 1);
      return [green6, red8, green1].map((c) => getCounterPower(state, c));
    };
    expect(run(3)).toEqual([1000, 1000, 1000]);
    expect(run(4)).toEqual([4000, 1000, 1000]);
  });

  it("EBP05-042 12.7 (Revenge): destroyed by an effect, another [23rd-century] battle card returns from your discard pile to your hand, not this one", () => {
    const { state, me } = setup(3);
    // ESD03-002 (on enter, both players' rank 3 or lower battle cards are destroyed) stacked on
    // a rank II red Godzilla (8.5.1).
    monster(state, me, godzilla(2), 3);
    place(state, me, real("EBP05-042"), 1);
    inDiscard(state, me, real("EBP05-041"));
    const after = settle(
      playMonster(state, me, inHand(state, me, real("ESD03-002"))),
    );
    const hand = self(after, me).hand.map(
      (c) => after.cards[c.cardId]?.deckCardNumber,
    );
    expect(hand).toContain("EBP05-041");
    expect(hand).not.toContain("EBP05-042");
    expect(
      self(after, me).discard.map((c) => after.cards[c.cardId]?.deckCardNumber),
    ).toContain("EBP05-042");
  });

  it("EBP05-042 Dominate (decision 896): +3,000 while your monster is level with or ahead of theirs", () => {
    const counter = (mine: 4 | 5) => {
      const { state, me, opp } = setup(mine);
      opp.monsterPosition = 5;
      return getCounterPower(state, place(state, me, real("EBP05-042"), 1));
    };
    expect(counter(4)).toBe(0);
    expect(counter(5)).toBe(3000);
  });

  it("EBP05-021 3.2, 3.4: when its rage is increased, you may put a King Ghidorah monster card from your discard pile under it", () => {
    const run = (withKg: boolean) => {
      const { state, me } = setup(3);
      monster(state, me, real("EBP05-021"), 3);
      if (withKg)
        inDiscard(state, me, monsterCard(2, { traits: ["King Ghidorah"] }));
      inDiscard(state, me, monsterCard(2, { traits: ["Godzilla"] }));
      const after = settle(
        gainRage(state, me, inHand(state, me, monsterCard(2))),
      );
      return self(after, me).invadingMonsterZone.map(
        (c) => after.cards[c.cardId]?.traits[0],
      );
    };
    // Under it (bottom first), then the monster itself.
    expect(run(true)).toEqual(["King Ghidorah", "King Ghidorah"]);
    // No King Ghidorah monster card in the discard pile: nothing goes under it.
    expect(run(false)).toEqual(["King Ghidorah"]);
  });
});

describe("EBP05 batch 1: Red Rage / Red Counter", () => {
  it("EBP05-028 12.4 (Awakening 6) and Dominate: +3,000 each, and they stack", () => {
    const counter = (mine: 3 | 5 | 6 | 7, theirs: 2 | 7) => {
      const { state, me, opp } = setup(mine);
      opp.monsterPosition = theirs;
      return getCounterPower(state, place(state, me, real("EBP05-028"), 1));
    };
    expect(counter(5, 7)).toBe(3000);
    expect(counter(6, 7)).toBe(6000);
    expect(counter(3, 2)).toBe(6000);
    expect(counter(7, 7)).toBe(9000);
  });

  it("EBP05-027 12.2, 5.13.3: on enter, +1 rage if your monster invaded this turn", () => {
    const run = (invaded: boolean) => {
      const { state, me } = setup(4);
      // In the hand before the invasion: legal actions are worked out once per state.
      const card = inHand(state, me, real("EBP05-027"));
      const s = invaded ? settle(invade(state, me, invader(state, me))) : state;
      const before = self(s, me).rage;
      const zone = getLegalActions(s, me.id).find(
        (a) => a.type === "playBattle" && a.cardInstanceId === card.instanceId,
      );
      if (zone?.type !== "playBattle") throw new Error("not playable");
      const after = settle(play(s, me, card, zone.zone));
      return self(after, me).rage - before;
    };
    expect(run(true)).toBe(1);
    expect(run(false)).toBe(0);
  });

  it("EBP05-030 10.8: +10,000 counter power with no cards in your hand", () => {
    const { state, me } = setup();
    const card = place(state, me, real("EBP05-030"), 1);
    expect(getCounterPower(state, card)).toBe(6000);
    me.hand = [];
    expect(getCounterPower(state, card)).toBe(16000);
  });

  it("EBP05-030 8.2.1, Dominate: 1 rank lower from your hand while your monster is level with or ahead of theirs", () => {
    const playable = (mine: 5 | 6) => {
      const { state, me, opp } = setup(mine);
      // Their monster in zone 6: rank 6 battle cards can be played (8.2.1), not rank 7.
      opp.monsterPosition = 6;
      return canPlay(state, me, inHand(state, me, real("EBP05-030")));
    };
    expect(playable(6)).toBe(true);
    expect(playable(5)).toBe(false);
  });

  it("EBP05-066 4.4.5.4, 5.12: destroys the opponent's battle cards in your monster's column; +1 rage when 2 are destroyed", () => {
    const run = (cards: Card[]) => {
      const { state, me, opp } = setup(3);
      opp.monsterPosition = 1;
      // Zones 3 and 8 are in the column of your monster's zone 3 (4.4.5.4).
      place(state, opp, cards[0] as Card, 3);
      if (cards[1]) place(state, opp, cards[1], 8);
      place(state, opp, battleCard({ id: 975204 }), 4);
      const before = self(state, me).rage;
      const after = settle(
        activate(state, me, inHand(state, me, real("EBP05-066"))),
      );
      return {
        left: zoneIds(opponentOf(after, me), after),
        rage: self(after, me).rage - before,
        bottom:
          after.cards[opponentOf(after, me).deck.at(-1)?.cardId ?? -1]
            ?.deckCardNumber,
      };
    };
    const two = run([battleCard(), battleCard()]);
    expect(two.left).toHaveLength(1);
    expect(two.rage).toBe(1);
    expect(run([battleCard()]).rage).toBe(0);
    // EBP05-030 goes to the bottom of its owner's deck instead (10.9), so only 1 is destroyed.
    const replaced = run([real("EBP05-030"), battleCard()]);
    expect(replaced.left).toHaveLength(1);
    expect(replaced.bottom).toBe("EBP05-030");
    expect(replaced.rage).toBe(0);
  });
});

describe("EBP05 batch 1: Gigan", () => {
  it("EBP05-045 10.8: +3,000 with a card named Godzilla Tower in your zones", () => {
    const { state, me } = setup();
    const gigan = place(state, me, real("EBP05-045"), 1);
    expect(getCounterPower(state, gigan)).toBe(3000);
    place(state, me, real("EBP05-044"), 2);
    expect(getCounterPower(state, gigan)).toBe(6000);
  });

  it("EBP05-045 8.3.1, Q32: on your opponent's turn, with no strategy card in play they can't play strategy cards whose original rank equals this card's zone number", () => {
    const run = (theirStrategy: boolean) => {
      const { state, me, opp } = opponentsTurn();
      place(state, me, real("EBP05-045"), 3);
      if (theirStrategy)
        opp.strategyZones[0].push({
          card: inHand(state, opp, strategyCard({ rank: 1 })),
          placedOnTurn: state.turn,
        });
      if (theirStrategy) opp.hand.pop();
      const three = inHand(state, opp, strategyCard({ rank: 3 }));
      const four = inHand(state, opp, strategyCard({ rank: 4 }));
      return [canActivate(state, opp, three), canActivate(state, opp, four)];
    };
    expect(run(false)).toEqual([false, true]);
    // With a strategy card of theirs in play, the lock is off.
    expect(run(true)).toEqual([true, true]);
  });

  it("EBP05-045 Q9: on your own turn the lock is off", () => {
    const { state, me } = setup(5);
    place(state, me, real("EBP05-045"), 3);
    const three = inHand(state, me, strategyCard({ rank: 3 }));
    expect(canActivate(state, me, three)).toBe(true);
  });
});
