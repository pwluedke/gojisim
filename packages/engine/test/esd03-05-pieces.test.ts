import type { Card } from "@gojisim/cards";
import { describe, expect, it } from "vitest";
import {
  applyAction,
  counterPowerOf,
  type GameState,
  getLegalActions,
  getThreat,
  type PlayerState,
} from "../src";
import { inHand, monster, onDeck, place, real } from "./fixtures/real";
import {
  activate,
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
  strategyCard,
} from "./fixtures/state";

// Dec 4, 2026: the English starters' cards that need #578's pieces (Dominate, a zone-number
// amount, a bound total rank, chooseCards). Dominate cites the cards' reminder text and Paul's
// ruling (Dec 4, decision 896): your monster card in the same zone as, or ahead of, theirs.

const pass = (state: GameState) =>
  applyAction(state, { type: "pass", player: state.turnPlayer });

const inStrategy = (state: GameState, player: PlayerState, card: Card) =>
  player.strategyZones[0].push({
    card: addCard(state, card, player.id),
    placedOnTurn: state.turn,
  });

/** Cards under the player's monster, bottom first (3.2). */
function under(state: GameState, player: PlayerState, cards: Card[]) {
  player.invadingMonsterZone.unshift(
    ...cards.map((c) => addCard(state, c, player.id)),
  );
}

const zoneIds = (player: PlayerState) =>
  Object.values(player.zones)
    .flat()
    .map((stack) => stack.at(-1)?.cardId);

describe("ESD03 Godzilla・Red, with Dominate", () => {
  it("ESD03-003 5.10, 5.13.1: on enter, the top card of your deck goes to your hand if it's a monster card, otherwise to your discard pile", () => {
    const run = (top: Card) => {
      const { state, me } = setup(3);
      monster(state, me, godzilla(3), 3);
      onDeck(state, me, top);
      const after = settle(
        playMonster(state, me, inHand(state, me, real("ESD03-003"))),
      );
      const ids = (cards: { cardId: number }[]) => cards.map((c) => c.cardId);
      return {
        hand: ids(self(after, me).hand).includes(top.id),
        discard: ids(self(after, me).discard).includes(top.id),
      };
    };
    expect(run(monsterCard(2, { id: 967201 }))).toEqual({
      hand: true,
      discard: false,
    });
    expect(run(battleCard({ id: 967202 }))).toEqual({
      hand: false,
      discard: true,
    });
  });

  it("ESD03-003 7.4.1, 5.12, 4.4.5.4 (Dominate): at the beginning of the opponent's counter phase, their rank 6 or lower battle cards in its column are destroyed, only while it dominates", () => {
    // `me` is the non-turn player; their monster is in zone 5. My zone 6 shares a column with
    // their zone 1, my zone 4 with their zone 2.
    const run = (
      mine: 4 | 6,
      ids: { zone: 1 | 2; id: number; rank: number }[],
    ) => {
      const { state, me, opp } = opponentsTurn();
      monster(state, me, real("ESD03-003"), mine);
      for (const c of ids)
        place(state, opp, battleCard({ id: c.id, rank: c.rank }), c.zone);
      const after = settleUntil(pass(state), "7.4.2");
      return zoneIds(opponentOf(after, me));
    };
    // Zone 6, ahead of their zone 5: the rank 6 in the column goes; the other column stays.
    expect(
      run(6, [
        { zone: 1, id: 967211, rank: 6 },
        { zone: 2, id: 967212, rank: 3 },
      ]),
    ).toEqual([967212]);
    // A rank 7 in the column stays.
    expect(run(6, [{ zone: 1, id: 967213, rank: 7 }])).toEqual([967213]);
    // Zone 4, behind their zone 5: no Dominate, the rank 6 in its column stays.
    expect(run(4, [{ zone: 2, id: 967214, rank: 6 }])).toEqual([967214]);
  });

  it("ESD03-004 5.10, 5.3: on enter, it reveals as many cards as its zone's number, adds up to 1 red Godzilla monster card to your hand, and shuffles the rest back into the deck", () => {
    const { state, me } = setup(4);
    monster(state, me, godzilla(4), 4);
    // The top 4: a battle card, a blue monster, the red Godzilla, a battle card; the 5th isn't
    // revealed.
    const fifth = onDeck(state, me, godzilla(3));
    onDeck(state, me, battleCard({ id: 967251 }));
    const red = onDeck(state, me, godzilla(3));
    onDeck(
      state,
      me,
      monsterCard(3, { traits: ["Godzilla"], colors: ["Blue"] }),
    );
    onDeck(state, me, battleCard({ id: 967252 }));
    const deck = self(state, me).deck.length;
    const after = settle(
      playMonster(state, me, inHand(state, me, real("ESD03-004"))),
    );
    const p = self(after, me);
    expect(p.hand.map((c) => c.cardId)).toContain(red.cardId);
    expect(p.hand.map((c) => c.cardId)).not.toContain(fifth.cardId);
    // One card taken, the other three back in the deck; none to the discard pile.
    expect(p.deck.length).toBe(deck - 1);
    expect(p.discard.map((c) => c.cardId)).not.toContain(967251);
    expect(p.deck.map((c) => c.cardId)).toEqual(
      expect.arrayContaining([967251, 967252]),
    );
  });

  it("ESD03-005 6.1.2, 12.4: +15,000 threat with a rank IV monster card under it, and +15,000 more in zone 8 (Awakening-8)", () => {
    const threat = (underRank: number, zone: 3 | 8) => {
      const { state, me } = setup(3);
      monster(state, me, real("ESD03-005"), zone);
      under(state, me, [godzilla(underRank)]);
      return getThreat(state, me.id);
    };
    expect(threat(4, 3) - threat(3, 3)).toBe(15000);
    expect(threat(3, 8) - threat(3, 3)).toBe(15000);
  });

  it("ESD03-005 7.5.1, 5.11: at the beginning of your end phase, with 3 or more rage, it may advance 1 zone", () => {
    const end = (rage: number) => {
      const { state, me } = setup(3);
      monster(state, me, real("ESD03-005"), 3);
      me.rage = rage;
      const after = settleUntil(pass(state), "7.3.2");
      return self(after, me).monsterPosition ?? 0;
    };
    expect(end(3) - end(2)).toBe(1);
  });

  it("ESD03-006 5.13.2: on enter, the opponent's rage goes down 1 only while their monster card is rank I; 6.1.2 (Dominate): +3,000 counter power", () => {
    const rage = (theirRank: number) => {
      const { state, me, opp } = setup(3);
      monster(state, opp, monsterCard(theirRank), 8);
      opp.rage = 2;
      const after = settle(
        play(state, me, inHand(state, me, real("ESD03-006")), 1),
      );
      return opponentOf(after, me).rage;
    };
    expect(rage(1)).toBe(1);
    expect(rage(2)).toBe(2);
    const counter = (mine: number) => {
      const { state, me } = setup(3);
      me.monsterPosition = mine as 1;
      place(state, me, real("ESD03-006"), 1);
      return counterPowerOf(state, self(state, me));
    };
    // Theirs in zone 8: mine in 8 dominates, mine in 6 doesn't.
    expect(counter(8) - counter(6)).toBe(3000);
  });

  it("ESD03-007 12.4: +3,000 counter power with your monster in zone 6 or beyond (Awakening-6)", () => {
    const counter = (mine: number) => {
      const { state, me } = setup(3);
      me.monsterPosition = mine as 1;
      place(state, me, real("ESD03-007"), 1);
      return counterPowerOf(state, self(state, me));
    };
    expect(counter(6) - counter(5)).toBe(3000);
  });

  it("ESD03-007 8.2.1, 8.6 (Dominate): after your monster invades, it can be played 1 rank lower while your monster is level with or ahead of theirs", () => {
    const playable = (from: 3 | 5, invaded: boolean) => {
      const { state, me, opp } = setup(from);
      // Their monster in zone 5: rank 5 battle cards can be played (8.2.1), not the rank 6.
      opp.monsterPosition = 5;
      const card = inHand(state, me, real("ESD03-007"));
      const s = invaded ? settle(invade(state, me, invader(state, me))) : state;
      return getLegalActions(s, me.id).some(
        (a) => a.type === "playBattle" && a.cardInstanceId === card.instanceId,
      );
    };
    // From zone 5, invading into zone 6: ahead of theirs, rank 5: playable.
    expect(playable(5, true)).toBe(true);
    // No invasion this turn: rank 6, not playable.
    expect(playable(5, false)).toBe(false);
    // From zone 3 into zone 4: behind theirs, no Dominate.
    expect(playable(3, true)).toBe(false);
  });

  it("ESD03-008 5.12, 10.5.3: with your monster rank III or higher, each player keeps 1 battle card and the rest are destroyed; with 3 or more rage, the opponent discards down to 2", () => {
    const run = (rank: number, rage: number) => {
      const { state, me, opp } = setup(8);
      monster(state, me, godzilla(rank), 8);
      me.rage = rage;
      place(state, me, battleCard(), 1);
      place(state, me, battleCard(), 2);
      place(state, opp, battleCard(), 1);
      place(state, opp, battleCard(), 2);
      opp.hand = [];
      for (let i = 0; i < 5; i++) inHand(state, opp, battleCard());
      const after = settle(
        activate(state, me, inHand(state, me, real("ESD03-008"))),
      );
      return {
        mine: zoneIds(self(after, me)).length,
        theirs: zoneIds(opponentOf(after, me)).length,
        hand: opponentOf(after, me).hand.length,
      };
    };
    expect(run(3, 3)).toEqual({ mine: 1, theirs: 1, hand: 2 });
    expect(run(3, 2)).toEqual({ mine: 1, theirs: 1, hand: 5 });
    // A rank II monster: nothing is destroyed.
    expect(run(2, 3)).toEqual({ mine: 2, theirs: 2, hand: 2 });
  });
});

describe("ESD04 Destoroyah・Blue, with Dominate", () => {
  it("ESD04-001 7.5.1, 5.9, 5.7.1 (Dominate): at the beginning of your end phase it may put a battle card from your hand on the bottom of your deck, then draw 1", () => {
    const bottom = (mine: 3 | 5) => {
      const { state, me, opp } = setup(mine);
      monster(state, me, real("ESD04-001"), mine);
      opp.monsterPosition = 4;
      me.hand = [];
      inHand(state, me, battleCard({ id: 967221 }));
      const after = settleUntil(pass(state), "7.3.2");
      return self(after, me).deck.at(-1)?.cardId;
    };
    expect(bottom(5)).toBe(967221);
    expect(bottom(3)).not.toBe(967221);
  });

  it("ESD04-004 5.13.2: on enter you may discard a strategy card; if you do, the opponent's rage goes down 1", () => {
    const { state, me, opp } = setup(3);
    monster(
      state,
      me,
      monsterCard(4, { traits: ["Destoroyah"], colors: ["Blue"] }),
      3,
    );
    opp.rage = 2;
    const strategy = inHand(state, me, strategyCard({ id: 967231 }));
    const after = settle(
      playMonster(state, me, inHand(state, me, real("ESD04-004"))),
    );
    expect(opponentOf(after, me).rage).toBe(1);
    expect(self(after, me).discard.map((c) => c.cardId)).toContain(
      strategy.cardId,
    );
  });

  it("ESD04-004 6.1.2 (Dominate): with a strategy card named Godzilla vs. Destoroyah in play, +10,000 total counter power", () => {
    const counter = (mine: number, withVs: boolean) => {
      const { state, me, opp } = setup(3);
      monster(state, me, real("ESD04-004"), mine as 1);
      opp.monsterPosition = 4;
      if (withVs) inStrategy(state, me, real("ESD04-006"));
      return counterPowerOf(state, self(state, me));
    };
    expect(counter(5, true) - counter(5, false)).toBe(10000);
    expect(counter(3, true) - counter(3, false)).toBe(0);
  });
});

describe("ESD05 King Ghidorah・Green, with Dominate", () => {
  const ghidorah = (rank: number) =>
    monsterCard(rank, { traits: ["King Ghidorah"], colors: ["Green"] });

  it("ESD05-001 5.7.3: on enter, as many cards as its zone's number go from the top of your deck to your discard pile", () => {
    const { state, me } = setup(4);
    monster(state, me, ghidorah(3), 4);
    for (let i = 0; i < 6; i++) onDeck(state, me, battleCard());
    const deck = self(state, me).deck.length;
    const after = settle(
      playMonster(state, me, inHand(state, me, real("ESD05-001"))),
    );
    expect(deck - self(after, me).deck.length).toBe(4);
  });

  it("ESD05-002 5.7.3, 5.12: on enter, the top card goes to the discard pile, then any of the opponent's battle cards whose total rank is at most its rank are destroyed", () => {
    const { state, me, opp } = setup(4);
    monster(state, me, ghidorah(4), 4);
    onDeck(state, me, battleCard({ rank: 5 }));
    const ranks = new Map([
      [967241, 2],
      [967242, 3],
      [967243, 4],
    ]);
    let zone = 1;
    for (const [id, rank] of ranks)
      place(state, opp, battleCard({ id, rank }), zone++ as 1);
    const after = settle(
      playMonster(state, me, inHand(state, me, real("ESD05-002"))),
    );
    const left = zoneIds(opponentOf(after, me));
    const gone = [...ranks.keys()].filter((id) => !left.includes(id));
    expect(gone.length).toBeGreaterThan(0);
    expect(
      gone.reduce((sum, id) => sum + (ranks.get(id) ?? 0), 0),
    ).toBeLessThanOrEqual(5);
  });

  it("ESD05-003 5.7.3 (Dominate): on enter, the top 3 cards of your deck go to your discard pile, only while your monster dominates", () => {
    const milled = (mine: 3 | 5) => {
      const { state, me, opp } = setup(mine);
      opp.monsterPosition = 4;
      for (let i = 0; i < 5; i++) onDeck(state, me, battleCard());
      const deck = self(state, me).deck.length;
      const after = settle(
        play(state, me, inHand(state, me, real("ESD05-003")), 1),
      );
      return deck - self(after, me).deck.length;
    };
    expect(milled(5)).toBe(3);
    expect(milled(3)).toBe(0);
  });
});
