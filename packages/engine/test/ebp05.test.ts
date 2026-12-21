import { type Card, getCardAbilities } from "@gojisim/cards";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  advance,
  advanceToDecision,
  applyAction,
  type CardInstance,
  checkInvariants,
  counterPowerOf,
  type GameState,
  getCounterPower,
  getLegalActions,
  getThreat,
  handPlayRankOver,
  isFreezeGuardOn,
  type PlayerState,
  setFreezeGuard,
} from "../src";
import {
  inDiscard,
  inHand,
  monster,
  onDeck,
  place,
  real,
} from "./fixtures/real";
import {
  activate,
  choose,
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
  settleUntil,
  setup,
} from "./fixtures/play";
import {
  addCard,
  battleCard,
  monsterCard,
  runTo,
  strategyCard,
} from "./fixtures/state";
import {
  abilitiesOf,
  abilitiesRemoved,
  clearRemovalCache,
  setTestAbilities,
} from "../src/testing";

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

describe("EBP05 batch 2: Destoroyah", () => {
  const destoroyahBattle = () =>
    battleCard({ traits: ["Destoroyah"], colors: ["Blue"], rank: 4 });

  it("EBP05-011 5.9: on enter, with 1 or fewer strategy cards in play, a Godzilla vs. Destoroyah from your discard pile is played and activated", () => {
    const run = (strategies: number) => {
      const { state, me } = setup(2);
      monster(
        state,
        me,
        monsterCard(2, { traits: ["Destoroyah"], colors: ["Blue"] }),
        2,
      );
      for (let i = 0; i < strategies; i++)
        me.strategyZones[i]?.push({
          card: inHand(state, me, strategyCard()),
          placedOnTurn: state.turn,
        });
      me.hand = [];
      inDiscard(state, me, real("EBP01-062"));
      const after = settle(
        playMonster(state, me, inHand(state, me, real("EBP05-011"))),
      );
      return self(after, me)
        .strategyZones.flat()
        .map((s) => after.cards[s.card.cardId]?.deckCardNumber);
    };
    expect(run(1)).toContain("EBP01-062");
    expect(run(2)).not.toContain("EBP01-062");
  });

  it("EBP05-034 10.6.4.1.2, 5.8: destroyed by the opponent's effect, a battle card with its name is played from your deck into zones 1-5", () => {
    const { state, me, opp } = setup(3);
    opp.monsterPosition = 1;
    // The opponent's EBP05-034 in zone 3, in the column of our monster's zone 3 (4.4.5.4): our
    // Heat Ray destroys it, an effect of its opponent's. Another copy waits in their deck.
    place(state, opp, real("EBP05-034"), 3);
    onDeck(state, opp, real("EBP05-034"));
    const after = settle(
      activate(state, me, inHand(state, me, real("EBP05-066"))),
    );
    const theirs = opponentOf(after, me);
    const placed = ([1, 2, 3, 4, 5] as const).flatMap((z) =>
      theirs.zones[z].map(
        (stack) => after.cards[stack.at(-1)?.cardId ?? -1]?.deckCardNumber,
      ),
    );
    expect(placed).toEqual(["EBP05-034"]);
    expect(
      theirs.deck.some(
        (c) => after.cards[c.cardId]?.deckCardNumber === "EBP05-034",
      ),
    ).toBe(false);
  });

  it("EBP05-037 10.8: +3,000 with another Destoroyah battle card in your zones", () => {
    const { state, me } = setup();
    const card = place(state, me, real("EBP05-037"), 1);
    expect(getCounterPower(state, card)).toBe(5000);
    place(state, me, destoroyahBattle(), 2);
    expect(getCounterPower(state, card)).toBe(8000);
  });

  it("EBP05-057 10.5.2.2.1, 4.4.5.2: either destroys rank 4 or lower in a zone and its adjacent zones, or 1 Destoroyah battle card", () => {
    const { state, me, opp } = setup(3);
    opp.monsterPosition = 1;
    // Zone 7's adjacent zones are 4, 6 and 8 (4.4.5.2).
    place(state, opp, battleCard({ id: 975301, rank: 4 }), 7);
    place(state, opp, battleCard({ id: 975302, rank: 3 }), 6);
    place(state, opp, battleCard({ id: 975303, rank: 5 }), 8);
    place(state, opp, battleCard({ id: 975304, rank: 2 }), 2);
    let s = advanceToDecision(
      activate(state, me, inHand(state, me, real("EBP05-057"))),
    );
    // Option 0 (a zone and its adjacent zones), then their zone 7.
    s = advanceToDecision(choose(s, (id) => id === "0"));
    s = choose(s, (id) => id.endsWith(":7"));
    const left = settle(s);
    expect(
      Object.values(opponentOf(left, me).zones)
        .flat()
        .map((stack) => stack.at(-1)?.cardId)
        .sort(),
    ).toEqual([975303, 975304]);
  });

  it("EBP05-059 Q9, Q10, 10.3.4: on your opponent's turn, a Destoroyah battle card they make you discard from your hand may be played", () => {
    const { state, me, opp } = opponentsTurn();
    me.strategyZones[0].push({
      card: inHand(state, me, real("EBP05-059")),
      placedOnTurn: state.turn,
    });
    me.hand = [];
    for (let i = 0; i < 4; i++) inHand(state, me, real("EBP05-037"));
    // EBP01-079: their strategy card makes you discard down to 3.
    const after = settle(
      activate(state, opp, inHand(state, opp, real("EBP01-079"))),
    );
    const mine = self(after, me);
    expect(mine.hand).toHaveLength(3);
    expect(
      Object.values(mine.zones)
        .flat()
        .map(
          (stack) => after.cards[stack.at(-1)?.cardId ?? -1]?.deckCardNumber,
        ),
    ).toEqual(["EBP05-037"]);
  });
});

describe("EBP05 batch 2: King Ghidorah and Godzilla", () => {
  it("EBP05-014 5.8: on enter, a King Ghidorah card from your deck goes to your discard pile", () => {
    const { state, me } = setup(2);
    monster(
      state,
      me,
      monsterCard(2, { traits: ["King Ghidorah"], colors: ["Green"] }),
      2,
    );
    const kg = inHand(state, me, kgBattle(4, 975401));
    me.hand.pop();
    me.deck.push(kg);
    const after = settle(
      playMonster(state, me, inHand(state, me, real("EBP05-014"))),
    );
    expect(self(after, me).discard.map((c) => c.cardId)).toContain(975401);
  });

  it("EBP05-016 5.11.1, 4.4.5.2: on enter, a battle card with [revenge] from your discard pile is played into a zone adjacent to it", () => {
    const { state, me } = setup(7);
    monster(
      state,
      me,
      monsterCard(3, { traits: ["King Ghidorah"], colors: ["Green"] }),
      7,
    );
    inDiscard(state, me, real("EBP05-042"));
    const after = settle(
      playMonster(state, me, inHand(state, me, real("EBP05-016"))),
    );
    const zones = self(after, me).zones;
    // Zone 7's adjacent zones are 4, 6 and 8.
    const at = ([1, 2, 3, 4, 5, 6, 7, 8] as const).filter((z) =>
      zones[z].some(
        (s) =>
          after.cards[s.at(-1)?.cardId ?? -1]?.deckCardNumber === "EBP05-042",
      ),
    );
    expect(at).toHaveLength(1);
    expect([4, 6, 8]).toContain(at[0]);
  });

  it("EBP05-009 3.2.3.1, 10.8: +5,000 threat in an odd zone, +5,000 total counter power in an even zone; on enter in zones 1-5, the opponent's rage -1", () => {
    const at = (zone: 3 | 4 | 6) => {
      const { state, me, opp } = setup(zone);
      opp.rage = 2;
      monster(state, me, godzilla(3, ["Blue"]), zone);
      const after = settle(
        playMonster(state, me, inHand(state, me, real("EBP05-009"))),
      );
      return {
        threat: getThreat(after, me.id),
        total: counterPowerOf(after, self(after, me)),
        rage: opponentOf(after, me).rage,
      };
    };
    const z3 = at(3);
    const z4 = at(4);
    const z6 = at(6);
    expect(z3.threat - z4.threat).toBe(5000);
    expect(z4.total - z3.total).toBe(5000);
    expect([z3.rage, z4.rage, z6.rage]).toEqual([1, 1, 2]);
  });

  it("EBP05-026 and EBP05-029 5.16.1: without a [mothra] battle card in your zones they can't engage", () => {
    for (const number of ["EBP05-026", "EBP05-029"]) {
      const total = (mothra: boolean) => {
        const { state, me } = setup();
        place(state, me, real(number), 1);
        if (mothra)
          place(
            state,
            me,
            battleCard({ traits: ["Mothra"], counterOrThreat: 0 }),
            2,
          );
        return counterPowerOf(state, self(state, me));
      };
      expect(total(true) - total(false)).toBe(
        real(number).counterOrThreat ?? 0,
      );
    }
  });
});

describe("EBP05 batch 2: the other option", () => {
  it("EBP05-057 10.5.2.2.1: the second option destroys 1 of the opponent's Destoroyah battle cards", () => {
    const { state, me, opp } = setup(3);
    opp.monsterPosition = 1;
    place(
      state,
      opp,
      battleCard({ id: 975311, rank: 8, traits: ["Destoroyah"] }),
      7,
    );
    place(state, opp, battleCard({ id: 975312, rank: 2 }), 2);
    let s = advanceToDecision(
      activate(state, me, inHand(state, me, real("EBP05-057"))),
    );
    s = settle(choose(s, (id) => id === "1"));
    expect(
      Object.values(opponentOf(s, me).zones)
        .flat()
        .map((stack) => stack.at(-1)?.cardId),
    ).toEqual([975312]);
  });
});

describe("EBP05 batch 3", () => {
  const minusZero = () =>
    battleCard({ traits: ["Minus Zero"], colors: ["Green"], rank: 3 });

  it("EBP05-004 5.13.1: on enter, with a [minus-zero] card in your discard pile, it advances to zone 5", () => {
    const run = (withMinusZero: boolean) => {
      const { state, me } = setup(2);
      monster(state, me, godzilla(4), 2);
      if (withMinusZero) inDiscard(state, me, minusZero());
      const after = settle(
        playMonster(state, me, inHand(state, me, real("EBP05-004"))),
      );
      return self(after, me).monsterPosition;
    };
    expect(run(true)).toBe(5);
    expect(run(false)).toBe(2);
  });

  it("EBP05-015 Q4, 8.6.1.1: invading after discarding a [minus-zero] card, 1 of the opponent's rank 6 or lower battle cards is destroyed per zone advanced", () => {
    const run = (paid: Card) => {
      const { state, me, opp } = setup(1);
      opp.monsterPosition = 8;
      monster(state, me, real("EBP05-015"), 1);
      place(state, opp, battleCard({ rank: 6 }), 3);
      place(state, opp, battleCard({ rank: 5 }), 4);
      place(state, opp, battleCard({ rank: 7 }), 6);
      const after = settle(invade(state, me, inHand(state, me, paid)));
      return Object.values(opponentOf(after, me).zones).flat().length;
    };
    // One zone: 1 destroyed. Two zones (an [invade-2] card): 2. Not [minus-zero]: none.
    expect(run(battleCard({ traits: ["Minus Zero"], invadeZones: 1 }))).toBe(2);
    expect(run(battleCard({ traits: ["Minus Zero"], invadeZones: 2 }))).toBe(1);
    expect(run(battleCard({ invadeZones: 1 }))).toBe(3);
  });

  it("EBP05-017 Q4, 8.6.1.1: invading after discarding a [minus-zero] card, the opponent's rage -1 per zone advanced", () => {
    const run = (paid: Card) => {
      const { state, me, opp } = setup(1);
      opp.rage = 3;
      monster(state, me, real("EBP05-017"), 1);
      const after = settle(invade(state, me, inHand(state, me, paid)));
      return opponentOf(after, me).rage;
    };
    expect(run(battleCard({ traits: ["Minus Zero"], invadeZones: 2 }))).toBe(1);
    expect(run(battleCard({ invadeZones: 2 }))).toBe(3);
  });

  it("EBP05-018 5.7.2: on enter, with 5 or more [minus-zero] cards in your discard pile, the opponent discards down to 2", () => {
    const run = (count: number) => {
      const { state, me, opp } = setup(4);
      monster(
        state,
        me,
        monsterCard(4, { traits: ["King Ghidorah"], colors: ["Green"] }),
        4,
      );
      for (let i = 0; i < count; i++) inDiscard(state, me, minusZero());
      const before = opp.hand.length;
      const after = settle(
        playMonster(state, me, inHand(state, me, real("EBP05-018"))),
      );
      return [before, opponentOf(after, me).hand.length];
    };
    expect(run(5)[1]).toBe(2);
    const [before, after] = run(4);
    expect(after).toBe(before);
  });

  it("EBP05-023 8.2.1, M2: your red Godzilla and Rodan battle cards in hand are played 1 rank lower", () => {
    const playable = (larva: boolean, card: Card) => {
      const { state, me, opp } = setup();
      opp.monsterPosition = 4;
      if (larva) place(state, me, real("EBP05-023"), 1);
      return canPlay(state, me, inHand(state, me, card));
    };
    const redGodzilla = battleCard({
      rank: 5,
      traits: ["Godzilla"],
      colors: ["Red"],
    });
    const blueGodzilla = battleCard({
      rank: 5,
      traits: ["Godzilla"],
      colors: ["Blue"],
    });
    const redRodan = battleCard({
      rank: 5,
      traits: ["Rodan"],
      colors: ["Red"],
    });
    expect(playable(false, redGodzilla)).toBe(false);
    expect(playable(true, redGodzilla)).toBe(true);
    expect(playable(true, redRodan)).toBe(true);
    expect(playable(true, blueGodzilla)).toBe(false);
  });

  it("EBP05-032 12.2: on enter, with a Baby Godzilla, Little Godzilla or Godzilla Jr. battle card in your zones, the opponent's rage -1", () => {
    const run = (withKid: boolean) => {
      const { state, me, opp } = setup();
      opp.rage = 2;
      if (withKid)
        place(state, me, battleCard({ traits: ["Little Godzilla"] }), 2);
      const after = settle(
        play(state, me, inHand(state, me, real("EBP05-032")), 1),
      );
      return opponentOf(after, me).rage;
    };
    expect(run(true)).toBe(1);
    expect(run(false)).toBe(2);
  });

  it("EBP05-055 4.4.5.3.1, 5.12: destroys the opponent's battle cards in zones numbered up to your monster's zone", () => {
    // Both monsters in zone 7: Dominate, so the rank 8 card is activated as rank 6.
    const { state, me, opp } = setup(7);
    opp.monsterPosition = 7;
    for (const zone of [2, 5, 6, 8] as const)
      place(state, opp, battleCard({ id: 975500 + zone }), zone);
    const after = settle(
      activate(state, me, inHand(state, me, real("EBP05-055"))),
    );
    expect(
      Object.values(opponentOf(after, me).zones)
        .flat()
        .map((s) => s.at(-1)?.cardId),
    ).toEqual([975508]);
  });

  it("EBP05-055 8.3.1, Dominate: rank 8, activated 2 ranks lower while your monster is level with or ahead of theirs", () => {
    const can = (mine: 5 | 6, theirs: 6 | 7) => {
      const { state, me, opp } = setup(mine);
      opp.monsterPosition = theirs;
      return canActivate(state, me, inHand(state, me, real("EBP05-055")));
    };
    // Zone 6, theirs in 6: Dominate, so rank 6 fits zone 6.
    expect(can(6, 6)).toBe(true);
    // Zone 6, theirs in 7: no Dominate, rank 8 doesn't fit.
    expect(can(6, 7)).toBe(false);
  });

  it("EBP05-063 X, Q33: destroys 1 of the opponent's lowest ranked battle cards", () => {
    const { state, me, opp } = setup(4);
    opp.monsterPosition = 1;
    place(state, opp, battleCard({ id: 975631, rank: 3 }), 2);
    place(state, opp, battleCard({ id: 975632, rank: 2 }), 3);
    place(state, opp, battleCard({ id: 975633, rank: 5 }), 4);
    const after = settle(
      activate(state, me, inHand(state, me, real("EBP05-063"))),
    );
    expect(
      Object.values(opponentOf(after, me).zones)
        .flat()
        .map((s) => s.at(-1)?.cardId)
        .sort(),
    ).toEqual([975631, 975633]);
  });

  it("EBP05-064 Q10, C2: on placement, +2 rage if your monster invaded this turn; on your turn, +5,000 total counter power with a Ghidorah or King Ghidorah monster", () => {
    const { state, me } = setup(5);
    monster(state, me, monsterCard(2, { traits: ["King Ghidorah"] }), 5);
    const card = inHand(state, me, real("EBP05-064"));
    const invaded = settle(invade(state, me, invader(state, me)));
    const before = self(invaded, me).rage;
    const total = counterPowerOf(invaded, self(invaded, me));
    const after = settle(activate(invaded, me, card));
    expect(self(after, me).rage - before).toBe(2);
    expect(counterPowerOf(after, self(after, me)) - total).toBe(5000);
  });

  it("EBP05-065 8.2.1, M3: on your opponent's turn, their battle cards in hand are 1 rank higher", () => {
    const { state, me, opp } = opponentsTurn();
    me.strategyZones[0].push({
      card: inHand(state, me, real("EBP05-065")),
      placedOnTurn: state.turn,
    });
    me.monsterPosition = 5;
    // Their rank 5 battle card fits my monster's zone 5 (8.2.1) until it is rank 6.
    const five = inHand(state, opp, battleCard({ rank: 5 }));
    const four = inHand(state, opp, battleCard({ rank: 4 }));
    expect(canPlay(state, opp, five)).toBe(false);
    expect(canPlay(state, opp, four)).toBe(true);
  });
});

describe("EBP05 batch 4", () => {
  const cardsIn = (state: GameState, player: PlayerState) =>
    Object.values(player.zones)
      .flat()
      .map((s) => state.cards[s.at(-1)?.cardId ?? -1]?.deckCardNumber);

  it("EBP05-024 5.5, E3: whenever your Godzilla battle card is played, look at the top 3 of your deck", () => {
    const { state, me } = setup();
    place(state, me, real("EBP05-024"), 1);
    for (let i = 0; i < 3; i++) onDeck(state, me, battleCard());
    const card = inHand(
      state,
      me,
      battleCard({ traits: ["Godzilla"], colors: ["Red"] }),
    );
    const s = advanceToDecision(play(state, me, card, 2));
    expect(s.pendingChoice?.options[0]?.abilityId).toBe(
      "EBP05-024#godzilla-look",
    );
  });

  it("EBP05-025 3.2, 5.7.3: at the beginning of your counter phase you may mill 1; an [invade-2] card goes under it for +5,000", () => {
    const run = (icon: 1 | 2) => {
      const { state, me } = setup();
      const card = place(state, me, real("EBP05-025"), 1);
      onDeck(state, me, battleCard({ invadeZones: icon }));
      const after = settleUntil(state, "7.4.3");
      return {
        under: (self(after, me).zones[1][0]?.length ?? 1) - 1,
        counter: getCounterPower(after, card),
      };
    };
    expect(run(2)).toEqual({ under: 1, counter: 8000 });
    expect(run(1)).toEqual({ under: 0, counter: 3000 });
  });

  it("EBP05-033 12.6.1: Evolution rank 7, trait Godzilla Jr.", () => {
    expect(getCardAbilities("EBP05-033").abilities).toContainEqual({
      kind: "keyword",
      keyword: { name: "evolution", rank: 7, trait: "Godzilla Jr." },
    });
  });

  it("EBP05-036 Dominate, 10.8.1: +5,000 while Dominate is active; destroyed at the beginning of your end phase with 5,000 or more counter power", () => {
    const run = (mine: 5 | 6) => {
      const { state, me, opp } = setup(mine);
      opp.monsterPosition = 6;
      const card = place(state, me, real("EBP05-036"), 1);
      const counter = getCounterPower(state, card);
      const after = settleUntil(state, "7.5.1");
      const end = settleUntil(after, "7.5.3");
      return { counter, left: cardsIn(end, self(end, me)) };
    };
    // Dominate: 9,000, so it destroys itself in the end phase.
    expect(run(6)).toEqual({ counter: 9000, left: [] });
    expect(run(5)).toEqual({ counter: 4000, left: ["EBP05-036"] });
  });

  it("EBP05-038 10.3.4, T3: discarded from your hand by the opponent's effect while their monster is in zones 4-8, you may play it; +5,000 with a Baby Godzilla, Little Godzilla or Godzilla Jr. battle card in your discard pile", () => {
    const { state, me, opp } = opponentsTurn();
    me.hand = [];
    for (let i = 0; i < 4; i++) inHand(state, me, real("EBP05-038"));
    const after = settle(
      activate(state, opp, inHand(state, opp, real("EBP01-079"))),
    );
    expect(cardsIn(after, self(after, me))).toEqual(["EBP05-038"]);
    const { state: s2, me: me2 } = setup();
    const card = place(s2, me2, real("EBP05-038"), 1);
    expect(getCounterPower(s2, card)).toBe(4000);
    inDiscard(s2, me2, battleCard({ traits: ["Baby Godzilla"] }));
    expect(getCounterPower(s2, card)).toBe(9000);
  });

  it("EBP05-039 5.12, 10.8: on enter it destroys 1 of the opponent's strategy cards (all with a card under it); +5,000 while they have none", () => {
    const { state, me, opp } = setup();
    for (let i = 0; i < 2; i++)
      opp.strategyZones[i]?.push({
        card: inHand(state, opp, strategyCard()),
        placedOnTurn: state.turn,
      });
    opp.hand.splice(-2);
    const after = settle(
      play(state, me, inHand(state, me, real("EBP05-039")), 1),
    );
    expect(opponentOf(after, me).strategyZones.flat()).toHaveLength(1);
    const { state: s2, me: me2 } = setup();
    const card = place(s2, me2, real("EBP05-039"), 1);
    expect(getCounterPower(s2, card)).toBe(10000);
  });

  it("EBP05-047 3.2: +10,000 with 7 or more cards under your monster card", () => {
    const { state, me } = setup();
    const card = place(state, me, real("EBP05-047"), 1);
    monster(state, me, godzilla(3), 6);
    for (let i = 0; i < 6; i++)
      me.invadingMonsterZone.unshift(inHand(state, me, monsterCard(1)));
    me.hand.splice(-6);
    expect(getCounterPower(state, card)).toBe(6000);
    me.invadingMonsterZone.unshift(inHand(state, me, monsterCard(1)));
    me.hand.pop();
    expect(getCounterPower(state, card)).toBe(16000);
  });

  it("EBP05-050 10.8: +5,000 per Heat Ray in your strategy zones; with Dominate and 5 [minus-zero] cards in your discard pile, 2 ranks lower from your hand", () => {
    const { state, me, opp } = setup(6);
    opp.monsterPosition = 6;
    const card = place(state, me, real("EBP05-050"), 1);
    expect(getCounterPower(state, card)).toBe(10000);
    me.strategyZones[0].push({
      card: inHand(state, me, real("EBP05-066")),
      placedOnTurn: state.turn,
    });
    me.hand.pop();
    expect(getCounterPower(state, card)).toBe(15000);
    const playable = (minusZero: number) => {
      const { state: s, me: m, opp: o } = setup(6);
      o.monsterPosition = 6;
      for (let i = 0; i < minusZero; i++)
        inDiscard(s, m, battleCard({ traits: ["Minus Zero"] }));
      return canPlay(s, m, inHand(s, m, real("EBP05-050")));
    };
    expect(playable(5)).toBe(true);
    expect(playable(4)).toBe(false);
  });

  it("EBP05-052 5.16.1, Q9: on your opponent's turn, with 2 or more of your battle cards in your zones, their rank 6 or lower battle cards don't engage", () => {
    const run = (mine: number) => {
      const { state, me, opp } = opponentsTurn();
      me.strategyZones[0].push({
        card: inHand(state, me, real("EBP05-052")),
        placedOnTurn: state.turn,
      });
      me.hand.pop();
      for (let i = 0; i < mine; i++)
        place(state, me, battleCard(), (i + 1) as 1);
      place(state, opp, battleCard({ rank: 6, counterOrThreat: 4000 }), 2);
      place(state, opp, battleCard({ rank: 7, counterOrThreat: 3000 }), 3);
      return counterPowerOf(state, opp);
    };
    expect(run(2)).toBe(3000);
    expect(run(1)).toBe(7000);
  });

  it("EBP05-067 5.13.1: your opponent's monster advances to zone 8", () => {
    const { state, me, opp } = setup(8);
    opp.monsterPosition = 3;
    const after = settle(
      activate(state, me, inHand(state, me, real("EBP05-067"))),
    );
    expect(opponentOf(after, me).monsterPosition).toBe(8);
  });
});

describe("EBP05 batch 5", () => {
  const minusZero = (id?: number) =>
    battleCard({
      ...(id ? { id } : {}),
      traits: ["Minus Zero"],
      colors: ["Green"],
    });
  const cardsIn = (state: GameState, player: PlayerState) =>
    Object.values(player.zones)
      .flat()
      .map((s) => state.cards[s.at(-1)?.cardId ?? -1]?.deckCardNumber);

  it("EBP05-001 Dominate, 10.5.4.1: at the beginning of your end phase, after it invaded, you may pay 1 rage to advance the opponent's monster 1 zone", () => {
    const run = (rage: number) => {
      const { state, me, opp } = setup(4);
      opp.monsterPosition = 4;
      monster(state, me, real("EBP05-001"), 4);
      me.rage = rage;
      const invaded = settle(invade(state, me, invader(state, me)));
      const end = settleUntil(invaded, "7.5.3");
      return {
        theirs: opponentOf(end, me).monsterPosition,
        rage: self(end, me).rage,
      };
    };
    expect(run(1)).toEqual({ theirs: 5, rage: 0 });
    // No rage to pay: nothing happens.
    expect(run(0).theirs).toBe(4);
  });

  it("EBP05-002 Q4, 5.10: invading into zone 6, a [minus-zero] card from the top 5 goes to your hand and the rest are shuffled back", () => {
    const run = (from: 4 | 5) => {
      const { state, me } = setup(from);
      monster(state, me, real("EBP05-002"), from);
      onDeck(state, me, minusZero(975201));
      const after = settle(invade(state, me, invader(state, me)));
      return self(after, me).hand.some((c) => c.cardId === 975201);
    };
    expect(run(5)).toBe(true);
    // Into zone 5: no.
    expect(run(4)).toBe(false);
  });

  it("EBP05-003 10.5.4, 5.10: on enter you may reveal as many cards as its zone number; with the reveal, an [invade-2] card goes to your hand and your battle cards are destroyed", () => {
    const { state, me } = setup(3);
    monster(state, me, godzilla(3), 3);
    place(state, me, battleCard(), 1);
    onDeck(state, me, battleCard({ id: 975202, invadeZones: 2 }));
    const after = settle(
      playMonster(state, me, inHand(state, me, real("EBP05-003"))),
    );
    expect(self(after, me).hand.some((c) => c.cardId === 975202)).toBe(true);
    expect(cardsIn(after, self(after, me))).toEqual([]);
  });

  it("EBP05-003 12.4 (Awakening 6): +5,000 threat", () => {
    const threat = (zone: 5 | 6) => {
      const { state, me } = setup(zone);
      monster(state, me, real("EBP05-003"), zone);
      return getThreat(state, me.id);
    };
    expect(threat(6) - threat(5)).toBe(5000);
  });

  it("EBP05-006 12.5.1, 3.4: Burst II; at the beginning of your counter phase, with 2 or more rage, +1 rage", () => {
    expect(getCardAbilities("EBP05-006").abilities).toContainEqual({
      kind: "keyword",
      keyword: { name: "burst", rank: 2 },
    });
    const run = (rage: number) => {
      const { state, me } = setup();
      monster(state, me, real("EBP05-006"), 6);
      me.rage = rage;
      return self(settleUntil(state, "7.4.3"), me).rage;
    };
    expect(run(2)).toBe(3);
    expect(run(1)).toBe(1);
  });

  it("EBP05-007 Q9, T5: on your turn, advancing into an even-numbered zone draws 2 and discards 2", () => {
    const run = (from: 1 | 2) => {
      const { state, me } = setup(from);
      monster(state, me, real("EBP05-007"), from);
      const before = state.log.length;
      const invaded = settle(invade(state, me, invader(state, me)));
      return invaded.log
        .slice(before)
        .filter((e) => e.type === "draw" && e.player === me.id).length;
    };
    // Zone 1 to 2: even, 2 drawn. Zone 2 to 3: odd, none.
    expect(run(1)).toBeGreaterThan(0);
    expect(run(2)).toBe(0);
  });

  it("EBP05-008 5.11.1: on enter in an odd-numbered zone, a Baby or Little Godzilla battle card with [evolution] is played from your discard pile", () => {
    const run = (zone: 2 | 3) => {
      const { state, me } = setup(zone);
      monster(state, me, godzilla(2, ["Blue"]), zone);
      inDiscard(state, me, real("EBP05-033"));
      const after = settle(
        playMonster(state, me, inHand(state, me, real("EBP05-008"))),
      );
      return cardsIn(after, self(after, me));
    };
    expect(run(3)).toEqual(["EBP05-033"]);
    expect(run(2)).toEqual([]);
  });

  it("EBP05-010 10.8: -30,000 threat in zones 6-8; in an odd zone your Baby, Little Godzilla and Godzilla Jr. battle cards adjacent to it get +5,000; on enter in an even zone, -1 opponent rage per blue battle card", () => {
    const threat = (zone: 5 | 6) => {
      const { state, me } = setup(zone);
      monster(state, me, real("EBP05-010"), zone);
      return getThreat(state, me.id);
    };
    expect(threat(5) - threat(6)).toBeGreaterThanOrEqual(30000);
    const { state, me } = setup(7);
    monster(state, me, real("EBP05-010"), 7);
    const kid = place(
      state,
      me,
      battleCard({ traits: ["Little Godzilla"] }),
      6,
    );
    expect(getCounterPower(state, kid)).toBe(6000);
    const run = (zone: 3 | 4) => {
      const { state: s, me: m, opp } = setup(zone);
      opp.rage = 3;
      monster(s, m, godzilla(4, ["Blue"]), zone);
      place(s, m, battleCard({ colors: ["Blue"] }), 1);
      place(s, m, battleCard({ colors: ["Blue"] }), 2);
      const after = settle(playMonster(s, m, inHand(s, m, real("EBP05-010"))));
      return opponentOf(after, m).rage;
    };
    expect(run(4)).toBe(1);
    expect(run(3)).toBe(3);
  });

  it("EBP05-043 12.7 (Revenge), Q2: destroyed by an effect, you may discard 1 to return another green [minus-zero] card from your discard pile", () => {
    const { state, me } = setup(3);
    monster(state, me, godzilla(2), 3);
    place(state, me, real("EBP05-043"), 1);
    inDiscard(state, me, minusZero(975203));
    inHand(state, me, battleCard({ id: 975204 }));
    const after = settle(
      playMonster(state, me, inHand(state, me, real("ESD03-002"))),
    );
    const hand = self(after, me).hand.map((c) => c.cardId);
    expect(hand).toContain(975203);
    expect(
      self(after, me).discard.map((c) => after.cards[c.cardId]?.deckCardNumber),
    ).toContain("EBP05-043");
  });

  it("EBP05-051 5.7.3, 5.11.1: mills 1; a battle card of rank up to your monster's zone number is played", () => {
    const run = (rank: number) => {
      const { state, me } = setup(4);
      onDeck(state, me, battleCard({ id: 975205, rank }));
      const after = settle(
        activate(state, me, inHand(state, me, real("EBP05-051"))),
      );
      return Object.values(self(after, me).zones)
        .flat()
        .map((s) => s.at(-1)?.cardId);
    };
    expect(run(4)).toEqual([975205]);
    expect(run(5)).toEqual([]);
  });

  it("EBP05-056 4.4.5.4: destroys the opponent's battle cards in the column of the Rodan battle card you choose", () => {
    const { state, me, opp } = setup(5);
    opp.monsterPosition = 1;
    // Our Rodan in zone 3: the opponent's zones 3 and 8 are in its column (as the Heat Ray test).
    place(state, me, battleCard({ traits: ["Rodan"] }), 3);
    place(state, opp, battleCard({ id: 975206 }), 3);
    place(state, opp, battleCard({ id: 975207 }), 8);
    place(state, opp, battleCard({ id: 975208 }), 4);
    const after = settle(
      activate(state, me, inHand(state, me, real("EBP05-056"))),
    );
    expect(
      Object.values(opponentOf(after, me).zones)
        .flat()
        .map((s) => s.at(-1)?.cardId),
    ).toEqual([975208]);
  });
});

describe("EBP05 batch 6: [overlord] (official glossary, Dec 17, 2026)", () => {
  it("glossary [overlord], 8.5.1: no monster card can be played onto an [overlord] invading monster, from the hand or by Burst", () => {
    const { state, me } = setup(4);
    monster(state, me, real("EBP05-019"), 4);
    const same = inHand(
      state,
      me,
      monsterCard(4, { traits: ["King Ghidorah"], colors: ["Green"] }),
    );
    expect(
      getLegalActions(state, me.id).some(
        (a) => a.type === "playMonster" && a.cardInstanceId === same.instanceId,
      ),
    ).toBe(false);
    // The same card onto an ordinary rank IV King Ghidorah: allowed (8.5.1).
    const { state: s2, me: m2 } = setup(4);
    monster(s2, m2, monsterCard(4, { traits: ["King Ghidorah"] }), 4);
    const other = inHand(
      s2,
      m2,
      monsterCard(4, { traits: ["King Ghidorah"], colors: ["Green"] }),
    );
    expect(
      getLegalActions(s2, m2.id).some(
        (a) =>
          a.type === "playMonster" && a.cardInstanceId === other.instanceId,
      ),
    ).toBe(true);
  });

  it("glossary [overlord]: the printed icon counts for a card without data yet", () => {
    const { state, me } = setup(4);
    // A made-up rank IV monster with the printed icon and no ability data.
    monster(
      state,
      me,
      monsterCard(4, {
        id: 975990,
        deckCardNumber: "ZZZ-OVERLORD",
        cardNumber: "ZZZ-OVERLORD",
        baseCardNumber: "ZZZ-OVERLORD",
        traits: ["Godzilla"],
        text: "[overlord] (Can only be put in your monster deck.)",
      }),
      4,
    );
    const same = inHand(state, me, monsterCard(4, { traits: ["Godzilla"] }));
    expect(
      getLegalActions(state, me.id).some(
        (a) => a.type === "playMonster" && a.cardInstanceId === same.instanceId,
      ),
    ).toBe(false);
  });

  it("glossary [overlord] 1.3.2.2: an [overlord] card in hand can still pay for an invasion, which advances 0 zones", () => {
    const { state, me } = setup(3);
    const before = self(state, me).monsterPosition;
    const after = settle(
      invade(state, me, inHand(state, me, real("EBP05-005"))),
    );
    expect(self(after, me).monsterPosition).toBe(before);
    expect(
      self(after, me).discard.map((c) => after.cards[c.cardId]?.deckCardNumber),
    ).toContain("EBP05-005");
  });

  it("EBP05-019 Q2, Q4: invading, you may put 3 [minus-zero] cards from your discard pile under it to destroy 3 opponent battle cards, mill 3 and play up to 3 King Ghidorah battle cards from your discard pile", () => {
    const run = (minusZero: number) => {
      const { state, me, opp } = setup(3);
      opp.monsterPosition = 8;
      monster(state, me, real("EBP05-019"), 3);
      for (let i = 0; i < minusZero; i++)
        inDiscard(state, me, battleCard({ traits: ["Minus Zero"] }));
      inDiscard(state, me, kgBattle(3, 975901));
      for (const zone of [1, 2, 3, 5] as const)
        place(state, opp, battleCard(), zone);
      const after = settle(invade(state, me, invader(state, me)));
      return {
        under: self(after, me).invadingMonsterZone.length - 1,
        theirs: Object.values(opponentOf(after, me).zones).flat().length,
        played: Object.values(self(after, me).zones)
          .flat()
          .some((s) => s.at(-1)?.cardId === 975901),
      };
    };
    expect(run(3)).toEqual({ under: 3, theirs: 1, played: true });
    // Only 2: the cost can't be paid, so nothing happens.
    expect(run(2)).toEqual({ under: 0, theirs: 4, played: false });
  });

  it("EBP05-035 3.2, 10.5.4: on enter you may put an Operation Freezing Maser! from your hand under it; at the beginning of your counter phase you may discard it to reduce the opponent's rage by 3", () => {
    const { state, me, opp } = setup();
    opp.rage = 4;
    inHand(state, me, real("EBP05-057"));
    const played = settle(
      play(state, me, inHand(state, me, real("EBP05-035")), 1),
    );
    expect(self(played, me).zones[1][0]).toHaveLength(2);
    const counter = settleUntil(played, "7.4.3");
    expect(opponentOf(counter, me).rage).toBe(1);
    expect(self(counter, me).zones[1][0]).toHaveLength(1);
  });

  it("EBP05-048 8.2.1, 3.2.5: 2 ranks lower when played on top of your Godzilla or [minus-zero] battle card; +5,000 with a Godzilla battle card under it", () => {
    const { state, me, opp } = setup(3);
    opp.monsterPosition = 6;
    place(state, me, battleCard({ id: 975902, traits: ["Godzilla"] }), 2);
    const card = inHand(state, me, real("EBP05-048"));
    const plays = getLegalActions(state, me.id).filter(
      (a) => a.type === "playBattle" && a.cardInstanceId === card.instanceId,
    );
    // Rank 8: only the play on top (8 - 2 = 6) fits the opponent's monster in zone 6.
    expect(plays.map((a) => a.type === "playBattle" && a.onTop)).toEqual([
      true,
    ]);
    const after = settle(applyAction(state, plays[0]!));
    const stack = self(after, me).zones[2][0];
    expect(stack?.map((c) => c.cardId)).toEqual([975902, real("EBP05-048").id]);
    expect(getCounterPower(after, stack!.at(-1)!)).toBe(14000);
  });
});

describe("#693 gaps: once per turn", () => {
  it("EBP05-013 3.4, 5.7.3: when its rage is increased it mills 2, only once per turn", () => {
    const { state, me } = setup(1);
    monster(state, me, real("EBP05-013"), 1);
    const deck = self(state, me).deck.length;
    // Both in hand first: legal actions are worked out once per state.
    const first = inHand(state, me, monsterCard(2));
    const second = inHand(state, me, monsterCard(2));
    let s = settle(gainRage(state, me, first));
    expect(self(s, me).deck.length).toBe(deck - 2);
    // A second increase the same turn: no more.
    s = settle(gainRage(s, me, second));
    expect(self(s, me).deck.length).toBe(deck - 2);
  });
});

describe("#693 gaps: EBP05-005 (notTraits, rageFloor)", () => {
  it("EBP05-005 5.12, 3.4: at the beginning of your counter phase with an empty hand, every battle card without [godzilla] is destroyed and it gains 3 rage", () => {
    const run = (emptyHand: boolean) => {
      const { state, me, opp } = setup(4);
      opp.monsterPosition = 8;
      monster(state, me, real("EBP05-005"), 4);
      place(state, me, battleCard({ id: 975951, traits: ["Godzilla"] }), 1);
      place(state, me, battleCard({ id: 975952, traits: ["Rodan"] }), 2);
      place(state, opp, battleCard({ id: 975953, traits: ["Mothra"] }), 3);
      place(state, opp, battleCard({ id: 975954, traits: ["Godzilla"] }), 5);
      if (emptyHand) me.hand = [];
      const before = self(state, me).rage;
      const after = settleUntil(state, "7.4.3");
      const ids = [self(after, me), opponentOf(after, me)].flatMap((p) =>
        Object.values(p.zones)
          .flat()
          .map((st) => st.at(-1)?.cardId),
      );
      return { ids: ids.sort(), rage: self(after, me).rage - before };
    };
    expect(run(true)).toEqual({ ids: [975951, 975954], rage: 3 });
    expect(run(false)).toEqual({
      ids: [975951, 975952, 975953, 975954],
      rage: 0,
    });
  });

  it("EBP05-005 1.3.3, Dominate: on the opponent's turn its rage can't be reduced below 3", () => {
    const run = (mine: 5 | 6) => {
      const { state, me, opp } = opponentsTurn();
      // A made-up strategy card of theirs: on placement, reduce their opponent's rage by 3.
      const source = strategyCard({ rank: 1 });
      setTestAbilities(source.deckCardNumber, {
        deckCardNumber: source.deckCardNumber,
        status: "implemented",
        abilities: [
          {
            kind: "triggered",
            id: "rage-down",
            trigger: { on: "placedInStrategyZone" },
            effects: [{ effect: "rage", player: "opponent", delta: -3 }],
          },
        ],
      });
      onTestFinished(() => setTestAbilities(source.deckCardNumber, null));
      monster(state, me, real("EBP05-005"), mine);
      opp.monsterPosition = 6;
      me.rage = 4;
      const after = settle(activate(state, opp, inHand(state, opp, source)));
      return self(after, me).rage;
    };
    // Zone 6, theirs in 6: Dominate, so 4 goes down only to 3.
    expect(run(6)).toBe(3);
    // Zone 5: no Dominate, so 4 goes to 1.
    expect(run(5)).toBe(1);
  });
});

describe("#693 gaps: hands to decks, draw up to", () => {
  it("EBP05-054 5.3, 5.4.2: both hands go into their decks, shuffled, then the opponent draws up to 3; the returned cards stay hidden in the log", () => {
    const { state, me, opp } = setup(5);
    const myHand = me.hand.length + 0;
    const oppDeck = opp.deck.length;
    const oppHand = opp.hand.length;
    const card = inHand(state, me, real("EBP05-054"));
    const handIds = new Set(opp.hand.map((c) => c.cardId));
    const before = state.log.length;
    const after = settle(activate(state, me, card));
    const mine = self(after, me);
    const theirs = opponentOf(after, me);
    expect(mine.hand).toHaveLength(0);
    expect(theirs.hand).toHaveLength(3);
    expect(theirs.deck.length).toBe(oppDeck + oppHand - 3);
    expect(mine.deck.length).toBeGreaterThanOrEqual(myHand);
    const logs = after.log.slice(before);
    expect(logs.filter((e) => e.type === "handToDeck")).toHaveLength(2);
    // No entry of the move names a card from their hand.
    for (const e of logs.filter((x) => x.type === "handToDeck"))
      expect(handIds.has(Number(e.payload["cardId"]))).toBe(false);
  });
});

describe("#693 gaps: reveal from the monster deck", () => {
  it("EBP05-053 5.10, 5.4: reveals your rank IV monster deck card; with [invade-2] or [overlord] on it, you draw 1", () => {
    const run = (rankFour: Card) => {
      const { state, me } = setup(5);
      me.monsterDeck = me.monsterDeck.filter(
        (c) => state.cards[c.cardId]?.rank !== 4,
      );
      me.monsterDeck.push(addCard(state, rankFour, me.id));
      const card = inHand(state, me, real("EBP05-053"));
      const hand = me.hand.length;
      const before = state.log.length;
      const after = settle(activate(state, me, card));
      return {
        drew: self(after, me).hand.length - (hand - 1),
        revealed: after.log
          .slice(before)
          .some(
            (e) => e.type === "reveal" && e.payload["cardId"] === rankFour.id,
          ),
      };
    };
    expect(run(monsterCard(4, { id: 975531, invadeZones: 2 }))).toEqual({
      drew: 1,
      revealed: true,
    });
    expect(run(real("EBP05-019"))).toEqual({ drew: 1, revealed: true });
    expect(run(monsterCard(4, { id: 975532, invadeZones: 1 }))).toEqual({
      drew: 0,
      revealed: true,
    });
  });

  it("EBP05-053 Q9, Q10: at the beginning of the counter phase on your opponent's turn, with your rank III+ [minus-zero] monster at 3 rage or more, 1 of their battle cards is destroyed", () => {
    const run = (rage: number) => {
      const { state, me, opp } = opponentsTurn();
      me.strategyZones[0].push({
        card: inHand(state, me, real("EBP05-053")),
        placedOnTurn: state.turn,
      });
      me.hand.pop();
      monster(state, me, monsterCard(3, { traits: ["Minus Zero"] }), 3);
      me.rage = rage;
      place(state, opp, battleCard(), 2);
      const after = settleUntil(state, "7.4.3");
      return Object.values(opponentOf(after, me).zones).flat().length;
    };
    expect(run(3)).toBe(0);
    expect(run(2)).toBe(1);
  });
});

describe("#693 gaps: by the source card's type", () => {
  /** A made-up card of `type` whose effect, on placement or entry, runs `effects`. */
  const madeUp = (
    type: "Monster" | "Battle" | "Strategy",
    effects: unknown[],
  ) => {
    const card =
      type === "Strategy"
        ? strategyCard({ rank: 1 })
        : type === "Battle"
          ? battleCard({ rank: 1 })
          : monsterCard(1);
    setTestAbilities(card.deckCardNumber, {
      deckCardNumber: card.deckCardNumber,
      status: "implemented",
      abilities: [
        {
          kind: "triggered",
          id: "effect",
          trigger:
            type === "Strategy"
              ? { on: "placedInStrategyZone" }
              : { on: "enter" },
          effects,
        },
      ] as never,
    });
    onTestFinished(() => setTestAbilities(card.deckCardNumber, null));
    return card;
  };
  const destroyAll = [
    {
      effect: "destroy",
      target: {
        select: { owner: "opponent", area: "zones", type: "Battle" },
        count: "all",
        chooser: "you",
      },
    },
  ];

  it("EBP05-040 5.12, 1.3.3: with Awakening 6 the opponent's monster cards' effects can't destroy it, their strategy cards' can; with Awakening 8, none of their effects can", () => {
    const survives = (mine: 6 | 8, type: "Monster" | "Strategy") => {
      const { state, me, opp } = opponentsTurn();
      me.monsterPosition = mine;
      place(state, me, real("EBP05-040"), 1);
      // A plain battle card beside it, which the effect always destroys (so it did run).
      place(state, me, battleCard({ id: 975401 }), 2);
      const source = madeUp(type, destroyAll);
      let after: GameState;
      if (type === "Strategy")
        after = settle(activate(state, opp, inHand(state, opp, source)));
      else {
        // Their rank I monster card, played onto their rank I monster (8.5.1).
        monster(state, opp, monsterCard(1, { traits: source.traits }), 5);
        after = settle(playMonster(state, opp, inHand(state, opp, source)));
      }
      const left = Object.values(self(after, me).zones)
        .flat()
        .map((st) => after.cards[st.at(-1)?.cardId ?? -1]?.deckCardNumber);
      expect(left).not.toContain(after.cards[975401]?.deckCardNumber);
      return left.includes("EBP05-040");
    };
    expect(survives(6, "Monster")).toBe(true);
    expect(survives(6, "Strategy")).toBe(false);
    expect(survives(8, "Strategy")).toBe(true);
  });

  it("EBP05-020 5.3: the opponent's battle cards' effects can't return your discard pile to your deck (only the shuffle happens); other effects still can", () => {
    const run = (type: "Battle" | "Strategy") => {
      const { state, me, opp } = opponentsTurn();
      monster(state, me, real("EBP05-020"), 3);
      for (let i = 0; i < 3; i++) inDiscard(state, me, battleCard());
      const source = madeUp(type, [
        { effect: "returnDiscardToDeck", player: "opponent" },
      ]);
      const after =
        type === "Strategy"
          ? settle(activate(state, opp, inHand(state, opp, source)))
          : settle(play(state, opp, inHand(state, opp, source), 2));
      return self(after, me).discard.length;
    };
    expect(run("Battle")).toBe(3);
    expect(run("Strategy")).toBe(0);
  });
});

describe("#693 gaps: a play granted by the host", () => {
  it("EBP05-031 3.2.5, 8.2: your Little Godzilla battle cards in hand can be played on top of it, ignoring their rank; other cards can't", () => {
    const { state, me, opp } = setup(3);
    // Their monster in zone 1: only rank 1 battle cards fit the normal play (8.2.1).
    opp.monsterPosition = 1;
    place(state, me, real("EBP05-031"), 2);
    const little = inHand(
      state,
      me,
      battleCard({ id: 975311, rank: 4, traits: ["Little Godzilla"] }),
    );
    const other = inHand(
      state,
      me,
      battleCard({ id: 975312, rank: 4, traits: ["Godzilla"] }),
    );
    const onTop = (c: CardInstance) =>
      getLegalActions(state, me.id).filter(
        (a) =>
          a.type === "playBattle" &&
          a.cardInstanceId === c.instanceId &&
          a.onTop,
      );
    expect(onTop(little).map((a) => a.type === "playBattle" && a.zone)).toEqual(
      [2],
    );
    expect(onTop(other)).toEqual([]);
    const after = settle(applyAction(state, onTop(little)[0]!));
    expect(self(after, me).zones[2][0]?.map((c) => c.cardId)).toEqual([
      real("EBP05-031").id,
      975311,
    ]);
  });
});

describe("#693 gaps: not advanced by the opponent", () => {
  it("EBP05-012 5.13.1, 1.3.3: the opponent's effects can't advance it; +5,000 threat per strategy card you have in play", () => {
    const run = (card: Card) => {
      const { state, me, opp } = setup(8);
      monster(state, opp, card, 3);
      // EBP05-067 Operation Yahata: advance the opponent's monster to zone 8.
      const after = settle(
        activate(state, me, inHand(state, me, real("EBP05-067"))),
      );
      return opponentOf(after, me).monsterPosition;
    };
    expect(run(real("EBP05-012"))).toBe(3);
    expect(run(monsterCard(4, { traits: ["Destoroyah"] }))).toBe(8);
    const { state, opp } = opponentsTurn();
    monster(state, opp, real("EBP05-012"), 3);
    const before = getThreat(state, opp.id);
    opp.strategyZones[0].push({
      card: inHand(state, opp, strategyCard()),
      placedOnTurn: state.turn,
    });
    expect(getThreat(state, opp.id) - before).toBe(5000);
  });
});

describe("#693 gaps: a trait of any kind", () => {
  it("EBP05-022 10.8, 7.4.2: +4,000 total counter power while you have a strategy card with a trait in play", () => {
    const total = (traits: string[] | null) => {
      const { state, me } = setup();
      place(state, me, real("EBP05-022"), 1);
      if (traits)
        me.strategyZones[0].push({
          card: inHand(state, me, strategyCard({ traits })),
          placedOnTurn: state.turn,
        });
      return counterPowerOf(state, self(state, me));
    };
    expect(total(["Minus Zero"]) - total(null)).toBe(4000);
    // A strategy card with no trait: nothing.
    expect(total([])).toBe(total(null));
  });
});

describe("#693 gaps", () => {
  it("EBP05-062 3.4, E8: the opponent's rage becomes half its current value, rounded up", () => {
    const run = (rage: number) => {
      const { state, me, opp } = setup(4);
      opp.rage = rage;
      const after = settle(
        activate(state, me, inHand(state, me, real("EBP05-062"))),
      );
      return opponentOf(after, me).rage;
    };
    // The card's own examples: 8 becomes 4, 3 becomes 2. And 1 stays 1, 0 stays 0.
    expect([8, 3, 1, 0].map(run)).toEqual([4, 2, 1, 0]);
  });
});

describe("#693 gaps: Godzilla Tower", () => {
  it("EBP05-044 4.4.5.4, 4.4.5.5.1 (Q46): on your turn it adds the counter power of the closest opponent battle card in its column: their higher-numbered zone of the pair, else the other", () => {
    const { state, me, opp } = setup(4);
    opp.monsterPosition = 2;
    // Your zone 1 faces their 5 and 6; 6 is next to the centre line.
    const tower = place(state, me, real("EBP05-044"), 1);
    const near = place(state, opp, battleCard({ counterOrThreat: 4000 }), 6);
    place(state, opp, battleCard({ counterOrThreat: 7000 }), 5);
    expect(getCounterPower(state, tower)).toBe(4000);
    // Zone 6 empty: the back-row card counts.
    opp.zones[6] = [];
    expect(getCounterPower(state, tower)).toBe(7000);
    expect(near).toBeDefined();
  });

  it("EBP05-044 Q9: nothing added on the opponent's turn; +3,000 in their monster's column (4.4.5.4)", () => {
    const { state, me, opp } = opponentsTurn();
    opp.monsterPosition = 5;
    const tower = place(state, me, real("EBP05-044"), 1);
    place(state, opp, battleCard({ counterOrThreat: 4000 }), 6);
    // Their monster in zone 5, in your zone 1's column: +3,000 only.
    expect(getCounterPower(state, tower)).toBe(3000);
  });

  it("EBP05-044 5.6: it doesn't move: a swap of your battle cards can't take it", () => {
    const { state, me } = setup(3);
    place(state, me, real("EBP05-044"), 1);
    place(state, me, battleCard({ id: 975441 }), 2);
    const after = settle(
      play(state, me, inHand(state, me, real("EBP01-057")), 4),
    );
    expect(self(after, me).zones[1][0]?.at(-1)?.cardId).toBe(
      real("EBP05-044").id,
    );
  });

  it("EBP05-044 (recursion guard): two cards that read each other's counter power settle; a read inside another read gives 0", () => {
    const { state, me, opp } = setup(4);
    opp.monsterPosition = 2;
    // A made-up card of theirs that reads like the Tower, with no turn gate, in their zone 6.
    const mirror = battleCard({ counterOrThreat: 1000 });
    setTestAbilities(mirror.deckCardNumber, {
      deckCardNumber: mirror.deckCardNumber,
      status: "implemented",
      abilities: [
        {
          kind: "continuous",
          id: "read",
          modifiers: [
            {
              stat: "counterPower",
              target: { owner: "you", area: "zones", this: true },
              amount: { closestColumnCounterPower: true },
            },
          ],
        },
      ],
    });
    onTestFinished(() => setTestAbilities(mirror.deckCardNumber, null));
    const tower = place(state, me, real("EBP05-044"), 1);
    const theirs = place(state, opp, mirror, 6);
    // A read inside another read gives 0: the Tower adds theirs' own 1,000, and theirs adds the
    // Tower's own 0, so both settle at 1,000 with no loop.
    expect(getCounterPower(state, tower)).toBe(1000);
    expect(getCounterPower(state, theirs)).toBe(1000);
  });
});

describe("#693 gaps: draws by a battle card's effect", () => {
  it("EBP05-046 5.4, 3.4: in zone 8, +1 rage for each card the opponent draws by a battle card's effect; not by a strategy card's", () => {
    const run = (type: "Battle" | "Strategy", zone: 8 | 7) => {
      const { state, me, opp } = opponentsTurn();
      place(state, me, real("EBP05-046"), zone);
      me.rage = 0;
      const source =
        type === "Battle" ? battleCard({ rank: 1 }) : strategyCard({ rank: 1 });
      setTestAbilities(source.deckCardNumber, {
        deckCardNumber: source.deckCardNumber,
        status: "implemented",
        abilities: [
          {
            kind: "triggered",
            id: "draw-two",
            trigger:
              type === "Battle"
                ? { on: "enter" }
                : { on: "placedInStrategyZone" },
            effects: [{ effect: "draw", player: "you", count: 2 }],
          },
        ],
      });
      onTestFinished(() => setTestAbilities(source.deckCardNumber, null));
      const card = inHand(state, opp, source);
      const after =
        type === "Battle"
          ? settle(play(state, opp, card, 2))
          : settle(activate(state, opp, card));
      return self(after, me).rage;
    };
    // The card's reminder: they draw 2, so +2.
    expect(run("Battle", 8)).toBe(2);
    expect(run("Strategy", 8)).toBe(0);
    expect(run("Battle", 7)).toBe(0);
  });

  // #741: Paul's online game, Dec 20 (turn 10).
  it("EBP05-046 with EPR-020, 10.4.3.2, 10.4.3.3, 5.4, 5.7: they draw 2 and discard 2 battle cards; their Godzilla takes your rage 3 to 1, then your King Ghidorah raises it to 3", () => {
    const { state, me, opp } = opponentsTurn();
    place(state, me, real("EBP05-046"), 8);
    me.rage = 3;
    opp.rage = 0;
    monster(state, opp, real("EPR-020"), 6);
    me.monsterPosition = 6; // Not zone 8, where it would crush King Ghidorah (11.3).
    opp.hand = [];
    // Destoroyah Perfect Form's "draw 2, then discard 2", at a rank they can play (8.2.1).
    const perfectForm = inHand(state, opp, { ...real("EBP02-037"), rank: 6 });
    for (let i = 0; i < 2; i++) onDeck(state, opp, battleCard());
    const after = settle(play(state, opp, perfectForm, 2));
    const changes = after.log
      .slice(state.log.length)
      .filter((e) => e.type === "rageChanged")
      .slice(0, 3)
      .map((e) => [
        e.player,
        e.payload["from"],
        e.payload["to"],
        String(e.payload["abilityId"]).split("#")[0],
      ]);
    expect(changes).toEqual([
      [me.id, 3, 2, "EPR-020"],
      [me.id, 2, 1, "EPR-020"],
      [me.id, 1, 3, "EBP05-046"],
    ]);
    // Your rage never reached 0, so EPR-020's own +2 never triggers (1.3.2.1, Q25).
    expect(self(after, opp).rage).toBe(0);
  });
});

describe("#693 gaps: Bonds of Kinship (losing abilities)", () => {
  const inStrategy = (state: GameState, player: PlayerState, card: Card) => {
    player.strategyZones[0].push({
      card: inHand(state, player, card),
      placedOnTurn: state.turn,
    });
    player.hand.pop();
  };

  it("EBP05-060 10.8, Q9: on your opponent's turn your Godzilla monster card loses its abilities; on your turn it has them", () => {
    // ESD01-003 Godzilla (2023): with 2 or more rage, +5,000 threat.
    const threat = (theirTurn: boolean, bonds: boolean) => {
      const { state, me } = theirTurn ? opponentsTurn() : setup(4);
      monster(state, me, real("ESD01-003"), 4);
      me.rage = 2;
      if (bonds) inStrategy(state, me, real("EBP05-060"));
      return getThreat(state, me.id);
    };
    expect(threat(true, false) - threat(true, true)).toBe(5000);
    expect(threat(false, true)).toBe(threat(false, false));
  });

  it("EBP05-060 glossary [overlord]: an [overlord] Godzilla monster loses [overlord] too (no ability or keyword left)", () => {
    const { state, me } = opponentsTurn();
    const overlord = monster(state, me, real("EBP05-005"), 4);
    expect(abilitiesRemoved(state, overlord)).toBe(false);
    inStrategy(state, me, real("EBP05-060"));
    expect(abilitiesRemoved(state, overlord)).toBe(true);
    expect(abilitiesOf(state, overlord).abilities).toEqual([]);
  });

  it("EBP05-060 (no loop): a removal whose targets are picked by reading abilities settles", () => {
    const { state, me } = opponentsTurn();
    // A made-up strategy card of mine that removes the abilities of my monsters with [overlord]:
    // picking them reads keywords, which reads abilities while the removal is being worked out.
    const source = strategyCard({ rank: 1 });
    setTestAbilities(source.deckCardNumber, {
      deckCardNumber: source.deckCardNumber,
      status: "implemented",
      abilities: [
        {
          kind: "continuous",
          id: "lose",
          modifiers: [
            {
              flag: "losesAbilities",
              target: { owner: "you", area: "monster", keyword: "overlord" },
            },
          ],
        },
      ],
    });
    onTestFinished(() => setTestAbilities(source.deckCardNumber, null));
    const overlord = monster(state, me, real("EBP05-005"), 4);
    inStrategy(state, me, source);
    expect(abilitiesRemoved(state, overlord)).toBe(true);
  });

  it("EBP05-060 8.2.1, 10.8: played ignoring its rank with a rank IV Godzilla monster; +10,000 total with a Baby Godzilla, Little Godzilla or Godzilla Jr. battle card", () => {
    const playable = (rank: 3 | 4) => {
      const { state, me, opp } = setup(4);
      opp.monsterPosition = 1;
      monster(state, me, godzilla(rank), 4);
      return canActivate(state, me, inHand(state, me, real("EBP05-060")));
    };
    expect(playable(4)).toBe(true);
    expect(playable(3)).toBe(false);
    const total = (kid: boolean) => {
      const { state, me } = setup(4);
      inStrategy(state, me, real("EBP05-060"));
      if (kid)
        place(
          state,
          me,
          battleCard({ traits: ["Godzilla Jr."], counterOrThreat: 0 }),
          2,
        );
      return counterPowerOf(state, self(state, me));
    };
    expect(total(true) - total(false)).toBe(10000);
  });

  it("EBP05-060 (cache): the cached removal answer matches a fresh one across seeded games", () => {
    let checked = 0;
    for (let g = 0; g < 3; g++) {
      let seed = 271 + g * 17;
      const rand = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
      const { state: start, me } = setup(4);
      monster(start, me, godzilla(4), 4);
      inStrategy(start, me, real("EBP05-060"));
      let state = start;
      for (let n = 0; n < 60 && state.result === null; n++) {
        const tops = state.players.flatMap((p) =>
          p.invadingMonsterZone.slice(-1),
        );
        const cached = tops.map((c) => abilitiesRemoved(state, c));
        clearRemovalCache();
        const fresh = tops.map((c) => abilitiesRemoved(state, c));
        expect(cached).toEqual(fresh);
        checked += tops.length;
        const who = state.pendingChoice?.player ?? state.turnPlayer;
        const legal = getLegalActions(state, who).filter(
          (a) => a.type !== "concede",
        );
        if (legal.length === 0) break;
        state = advanceToDecision(
          applyAction(state, legal[Math.floor(rand() * legal.length)]!),
        );
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});

describe("#693: Crystal Prison (stacks under a strategy card)", () => {
  /** My Crystal Prison in strategy zone 1, placed this turn; battle cards in zones 1 to 4. */
  const prison = () => {
    const { state, me, opp } = setup(6);
    const card = inHand(state, me, real("EBP05-058"));
    me.hand.pop();
    me.strategyZones[0].push({ card, placedOnTurn: state.turn });
    // Zone 1: an evolution-style stack (rank 2 under rank 3, played by an effect).
    const low = place(state, me, battleCard({ rank: 2 }), 1);
    const top = addCard(state, battleCard({ rank: 3 }), me.id);
    top.playedVia = "effect";
    me.zones[1][0]!.push(top);
    place(state, me, battleCard({ rank: 4 }), 2);
    place(state, me, battleCard({ rank: 5 }), 3);
    place(state, me, battleCard({ type: "Token", rank: 1 }), 4);
    return { state, me, opp, card, low, top };
  };
  const prisonOf = (state: GameState, player: PlayerState) =>
    self(state, player).strategyZones[0][0];
  const allIds = (state: GameState) =>
    state.players
      .flatMap((p) => [
        ...Object.values(p.zones).flat(2),
        ...p.hand,
        ...p.deck,
        ...p.discard,
        ...p.monsterDeck,
        ...p.invadingMonsterZone,
        ...p.strategyZones
          .flat()
          .flatMap((s) => [s.card, ...(s.under ?? []).flat()]),
      ])
      .map((c) => c.instanceId);

  it("EBP05-058 3.2.2, 3.2.4, 4.1.4, 9.1.4.2: at the beginning of your end phase, your rank 4 or lower battle cards' stacks go under it in order, as new cards; a battle token disappears", () => {
    const { state, me } = prison();
    const ended = runTo(state, "7.5.3");
    const under = prisonOf(ended, me)?.under ?? [];
    const ranks = under.map((stack) =>
      stack.map((c) => ended.cards[c.cardId]?.rank),
    );
    expect(ranks).toEqual([[2, 3], [4]]);
    // New cards (4.1.4): nothing from the field comes along.
    expect(under.flat().some((c) => c.playedVia !== undefined)).toBe(false);
    // The rank 5 stays; the token is gone (9.1.4.2), the zones it left are empty.
    expect(self(ended, me).zones[3]).toHaveLength(1);
    expect([1, 2, 4].map((z) => self(ended, me).zones[z as 1].length)).toEqual([
      0, 0, 0,
    ]);
    expect(ended.log.some((e) => e.type === "tokenGone")).toBe(true);
    expect(new Set(allIds(ended)).size).toBe(allIds(ended).length);
  });

  it("EBP05-058 5.11.1, 3.2.4, 11.5.1: when it leaves (destroyed), the stacks are in the discard pile until its ability resolves; each stack is played as it is in a zone its owner picks (a play, so [enter] can trigger); an occupied zone overloads", () => {
    const { state, me, opp } = prison();
    const ended = runTo(state, "7.5.3");
    // A destroy effect of the opponent's (5.12) on the Prison, on the next turn.
    const theirs = settle(runTo(advance(ended), "7.3.2"));
    expect(theirs.turnPlayer).toBe(opp.id);
    const source = strategyCard({ rank: 1 });
    setTestAbilities(source.deckCardNumber, {
      deckCardNumber: source.deckCardNumber,
      status: "implemented",
      abilities: [
        {
          kind: "triggered",
          id: "smash",
          trigger: { on: "placedInStrategyZone" },
          effects: [
            {
              effect: "destroy",
              target: {
                select: { owner: "opponent", area: "strategy" },
                count: "all",
                chooser: "you",
              },
            },
          ],
        },
      ],
    });
    onTestFinished(() => setTestAbilities(source.deckCardNumber, null));
    const smash = inHand(theirs, self(theirs, opp), source);
    let s = activate(theirs, opp, smash);
    // 3.2.4 (Monarch, Dec 18): until its ability resolves, the stacks are in my discard pile with
    // it, where anything reading the pile sees them (a count, a Revenge).
    for (let i = 0; i < 40 && s.pendingChoice?.kind !== "zone"; i++)
      s = advanceToDecision(choose(s, (id) => id === "yes" || id !== "done"));
    expect(s.pendingChoice?.player).toBe(me.id);
    const waitingIds = self(s, me).waitingStacks?.flatMap((w) =>
      w.stacks.flat(),
    );
    const discardRanks = self(s, me)
      .discard.filter((c) => waitingIds?.includes(c.instanceId))
      .map((c) => s.cards[c.cardId]?.rank);
    expect(discardRanks).toEqual([2, 3, 4]);
    expect(
      self(s, me).discard.some(
        (c) => s.cards[c.cardId]?.deckCardNumber === "EBP05-058",
      ),
    ).toBe(true);
    // My picks: the first stack to zone 3 (holding the rank 5: overload), the second to zone 1.
    const picks = [3, 1];
    for (let i = 0; i < 40 && s.pendingChoice; i++) {
      const choice = s.pendingChoice;
      if (choice.kind === "zone" && choice.player === me.id) {
        const zone = picks.shift() as number;
        s = choose(s, (id) => id === `${me.id}:${zone}`);
      } else s = choose(s, (id) => id === "yes" || id !== "done");
      s = advanceToDecision(s);
    }
    s = settle(s);
    expect(self(s, me).strategyZones[0]).toHaveLength(0);
    expect(self(s, me).waitingStacks).toBeUndefined();
    const ranksIn = (z: number) =>
      self(s, me).zones[z as 1].map((stack) =>
        stack.map((c) => s.cards[c.cardId]?.rank),
      );
    // Zone 1: the rank 4 alone. Zone 3: overload (11.5.1), only the last placed stays.
    expect(ranksIn(1)).toEqual([[4]]);
    expect(ranksIn(3)).toEqual([[2, 3]]);
    const played = s.log.filter(
      (e) =>
        e.type === "place" && e.payload["abilityId"] === "EBP05-058#release",
    );
    expect(played.map((e) => e.payload["to"])).toEqual(["zone 3", "zone 1"]);
    expect(played.every((e) => e.payload["played"] === true)).toBe(true);
    expect(
      s.log.some((e) => e.type === "destroy" && e.payload["rule"] === "11.5"),
    ).toBe(true);
    expect(new Set(allIds(s)).size).toBe(allIds(s).length);
  });

  it("EBP05-058 7.2.3: discarded at the start of your next turn, the stacks come back too; nothing under it, nothing happens", () => {
    const { state, me } = prison();
    const ended = runTo(state, "7.5.3");
    // On to my next turn's main phase, answering every choice with its first option.
    let s = ended;
    for (
      let i = 0;
      i < 400 &&
      !(
        s.turnPlayer === me.id &&
        s.step === "7.3.2" &&
        s.turn > state.turn + 1
      );
      i++
    )
      s = s.pendingChoice
        ? advanceToDecision(choose(s, (id) => id !== "done"))
        : s.step === "7.3.2"
          ? applyAction(s, { type: "pass", player: s.turnPlayer })
          : advance(s);
    expect(s.log.some((e) => e.type === "leftStrategyZone")).toBe(true);
    expect(self(s, me).waitingStacks).toBeUndefined();
    const replayed = s.log.filter(
      (e) =>
        e.type === "place" && e.payload["abilityId"] === "EBP05-058#release",
    );
    expect(replayed).toHaveLength(2);
    // An empty Prison logs nothing when it leaves.
    const empty = setup(6);
    const card = inHand(empty.state, empty.me, real("EBP05-058"));
    empty.me.hand.pop();
    empty.me.strategyZones[0].push({
      card,
      placedOnTurn: empty.state.turn - 2,
    });
    const next = runTo(advance(runTo(empty.state, "7.5.3")), "7.3.2", 400);
    expect(next.log.some((e) => e.type === "leftStrategyZone")).toBe(false);
  });
});

describe("Dec 18 Set 5 crash sweep: forced positions for abilities no sweep game reached", () => {
  /**
   * From a forced position, plays on with seeded legal moves under the freeze guard, checking the
   * invariants after each (except the card count: the position's hand is made by hand).
   */
  const playOn = (start: GameState, steps = 150) => {
    const was = isFreezeGuardOn();
    setFreezeGuard(true);
    onTestFinished(() => setFreezeGuard(was));
    let seed = 4242;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    let state = advanceToDecision(start);
    let moves = 0;
    for (; moves < steps && state.result === null; moves++) {
      const who = state.pendingChoice?.player ?? state.turnPlayer;
      const legal = getLegalActions(state, who).filter(
        (a) => a.type !== "concede",
      );
      if (legal.length === 0) break;
      state = advanceToDecision(
        applyAction(state, legal[Math.floor(rand() * legal.length)]!),
      );
      expect(
        checkInvariants(state).filter((p) => !p.startsWith("card count")),
      ).toEqual([]);
    }
    return moves;
  };

  it("EBP05-059 10.3.4: after the forced discard plays a Destoroyah battle card, the game plays on cleanly", () => {
    const { state, me, opp } = opponentsTurn();
    me.strategyZones[0].push({
      card: inHand(state, me, real("EBP05-059")),
      placedOnTurn: state.turn,
    });
    me.hand = [];
    for (let i = 0; i < 4; i++) inHand(state, me, real("EBP05-037"));
    const after = settle(
      activate(state, opp, inHand(state, opp, real("EBP01-079"))),
    );
    expect(
      after.log.some(
        (e) => e.payload["abilityId"] === "EBP05-059#discard-play",
      ),
    ).toBe(true);
    expect(playOn(after)).toBeGreaterThan(20);
  });

  it("EBP05-038 10.3.4, T3: after the forced discard plays Fire Rodan, the game plays on cleanly", () => {
    const { state, me, opp } = opponentsTurn();
    me.hand = [];
    for (let i = 0; i < 4; i++) inHand(state, me, real("EBP05-038"));
    const after = settle(
      activate(state, opp, inHand(state, opp, real("EBP01-079"))),
    );
    expect(
      after.log.some(
        (e) => e.payload["abilityId"] === "EBP05-038#discard-play",
      ),
    ).toBe(true);
    expect(playOn(after)).toBeGreaterThan(20);
  });
});
