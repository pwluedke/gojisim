import { readFileSync } from "node:fs";
import { type Card, getTokenCard } from "@gojisim/cards";
import {
  advanceToDecision,
  counterPowerOf,
  getThreat,
  type Action,
  applyAction,
  type GameState,
  getLegalActions,
  type PlayerState,
  type ZoneNumber,
  hasFlag,
  sameColumn,
  type GameRecord,
  type PlayerId,
  replayAll,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import {
  blockingPlays,
  boostOf,
  REMOVAL_PRICE,
  REMOVAL_PRICE_GROUP1,
  REMOVAL_PRICE_GROUP2,
  REMOVAL_PRICE_MEASURED,
  invasionWinsNextTurn,
  cardRulesDead,
  type CardRulesOptions,
  forcedPlays,
  forgetCounterWays,
  rememberedCounterSteps,
  removalBelowPrice,
  removalBestPicks,
  removalVerdicts,
  protectsOthers,
  cardEffectsWorth,
  threatIfLeft,
  enterAwakening,
  hasRevenge,
  landingIntoCounter,
  isPushStrategy,
  pushesIntoCounter,
  losesWithoutStrategy,
  reachZone,
  recursFromDiscard,
  rescuedPlays,
  slowCounterDeck,
  tanglerDeck,
} from "./cardRules";
import type { Decklist } from "./types";
import { difficultySettings, PRESETS } from "./difficulty";
import { botInput, decklistsOf, seededRng } from "./input";
import { decide } from "./ismcts";
import { counters } from "./rules";
import { traceSink } from "./trace";
import { add, DECKS, real, withGodzilla1995 } from "./testkit/cardRules";

/** The card-play rules for Medium and Hard (Nov 12), on built positions at P1's play timing. */

/** The decklists, with the cards the positions add, so the bot's own hidden cards fit its list. */
const LISTS = decklistsOf([
  {
    ...DECKS[0],
    monsterDeck: [...DECKS[0].monsterDeck, real("ESD01-004")],
    mainDeck: [...DECKS[0].mainDeck, real("EBP03-013"), real("ESD01-016")],
  },
  DECKS[1],
]);

/** #265's position's decklists: the starter plus the cards `exposed` adds, nothing it takes out. */
const LISTS_265 = decklistsOf([
  {
    ...DECKS[0],
    monsterDeck: [...DECKS[0].monsterDeck, real("ESD01-004")],
    mainDeck: [
      ...DECKS[0].mainDeck,
      real("EBP01-073"),
      real("ESD01-007"),
      real("EBP03-004"),
      // As in LISTS: the hidden deck holds one card more than the starter's count leaves.
      real("ESD01-016"),
      ...Array.from({ length: 6 }, () => real("EBP01-002")),
    ],
  },
  DECKS[1],
]);

/** #305's lists: Godzilla (2023) ESC01-004 and the King in yours, King Ghidorah (1991) in theirs. */
const LISTS_305 = decklistsOf([
  {
    ...DECKS[0],
    mainDeck: [
      ...DECKS[0].mainDeck,
      real("ESC01-004"),
      real("EBP01-075"),
      // As in LISTS: the hidden deck holds one card more than the starter's count leaves.
      real("ESD01-016"),
    ],
  },
  { ...DECKS[1], monsterDeck: [...DECKS[1].monsterDeck, real("EBP02-047")] },
]);

// Some tests run the search (24 decisions), which takes seconds on a slow CI runner.
describe(
  "the card-play rules (Nov 12), Medium and Hard",
  { timeout: 60_000 },
  () => {
    it("#255: Godzilla (1995) EBP03-013 loses the game with empty strategy zones, read from its ability data", () => {
      expect(losesWithoutStrategy("EBP03-013")).toBe(true);
      expect(losesWithoutStrategy("ESD01-003")).toBe(false);
      expect(losesWithoutStrategy("EBP02-072")).toBe(false);
    });

    it("#255: with no strategy card in play or playable this turn, playing it is left out", () => {
      expect(withGodzilla1995().ruledOut()).toBe(true);
    });

    it("#255: with a strategy card already in a strategy zone, or one in hand it can play this turn, it may be played", () => {
      const inZone = withGodzilla1995();
      inZone.p1.strategyZones[0] = [
        {
          card: add(inZone.state, real("ESD01-016"), "P1"),
          placedOnTurn: inZone.state.turn,
        },
      ];
      expect(inZone.ruledOut()).toBe(false);
      const inHand = withGodzilla1995();
      inHand.p1.hand.push(add(inHand.state, real("ESD01-016"), "P1"));
      expect(
        getLegalActions(inHand.state, "P1").some(
          (a) => a.type === "activateStrategy",
        ),
      ).toBe(true);
      expect(inHand.ruledOut()).toBe(false);
    });

    it("#255: Medium (12% blunders included) and Hard never play it there; Easy has no card rules", () => {
      expect(difficultySettings(PRESETS.easy).cardRules).toBe(0);
      expect(difficultySettings(PRESETS.medium).cardRules).toBe(1);
      expect(difficultySettings(PRESETS.hard).cardRules).toBe(1);
      const { state, play } = withGodzilla1995();
      const action = play();
      expect(action).toBeDefined();
      for (const level of [PRESETS.medium, PRESETS.hard])
        for (let seed = 0; seed < 12; seed++) {
          const settings = {
            ...difficultySettings(level),
            iterations: 40,
            maxMs: 1e9,
            // Every pick a blunder at Medium, to check blunders too.
            ...(level === PRESETS.medium && seed % 2 ? { blunder: 1 } : {}),
          };
          const picked = decide(
            botInput(
              state,
              "P1",
              LISTS,
              seededRng(`card-rules-${level}-${seed}`),
              settings,
            ),
          ).action;
          expect(picked).not.toEqual(action);
        }
    });

    /**
     * #246: P1 in its zone 8; the opponent's zone 8 holds a rank 4 battle card, and a rank 3 one is
     * in zone 1. In hand: Godzilla 2000: Millennium EBP02-038 (destroy 1 of the opponent's rank 5
     * or lower battle cards) and Heat Ray ESD01-016 to pay for the invasion.
     */
    function blockedZone8() {
      const { state, p1 } = withGodzilla1995();
      p1.hand = [];
      p1.monsterPosition = 8;
      const opp = state.players[1] as PlayerState;
      const blocker = add(state, { ...real("ESD02-011"), rank: 4 }, "P2");
      const other = add(state, { ...real("ESD02-012"), rank: 3 }, "P2");
      opp.zones[8] = [[blocker]];
      opp.zones[1] = [[other]];
      p1.hand.push(
        add(state, real("EBP02-038"), "P1"),
        add(state, real("ESD01-016"), "P1"),
      );
      return { state, blocker, other };
    }

    it("#246, 8.6.2: in zone 8 behind a blocker a play can destroy, no invading into it and no pass; the clearing play stays", () => {
      const { state } = blockedZone8();
      const legal = getLegalActions(state, "P1");
      const dead = cardRulesDead(state, legal, "P1");
      expect(legal.filter((a) => a.type === "invade").length).toBeGreaterThan(
        0,
      );
      for (const a of legal)
        if (a.type === "invade" || a.type === "pass")
          expect(dead.has(a)).toBe(true);
      expect(
        legal.some((a) => a.type === "activateStrategy" && !dead.has(a)),
      ).toBe(true);
    });

    it("#246: inside the clearing play, only the answers that clear zone 8 stay (the blocker as the target)", () => {
      const { state, blocker, other } = blockedZone8();
      let s = state;
      const activate = getLegalActions(s, "P1").find(
        (a) => a.type === "activateStrategy",
      )!;
      s = advanceToDecision(applyAction(s, activate));
      // Answer until the target pick, taking any answer that keeps the blocker reachable.
      for (let i = 0; i < 5 && s.pendingChoice?.kind !== "target"; i++) {
        const legal = getLegalActions(s, "P1");
        const dead = cardRulesDead(s, legal, "P1");
        const keep = legal.find((a) => a.type === "choose" && !dead.has(a))!;
        s = advanceToDecision(applyAction(s, keep));
      }
      expect(s.pendingChoice?.kind).toBe("target");
      const legal = getLegalActions(s, "P1");
      const dead = cardRulesDead(s, legal, "P1");
      const target = (id: string) =>
        legal.find((a) => a.type === "choose" && a.optionId === id)!;
      expect(dead.has(target(blocker.instanceId))).toBe(false);
      expect(dead.has(target(other.instanceId))).toBe(true);
    });

    it("#246: with nothing that can clear it, invading and passing stay (no rule to apply)", () => {
      const { state } = blockedZone8();
      const p1 = state.players[0] as PlayerState;
      p1.hand = p1.hand.filter(
        (c) => state.cards[c.cardId]?.cardNumber !== "EBP02-038",
      );
      const legal = getLegalActions(state, "P1");
      expect(cardRulesDead(state, legal, "P1").size).toBe(0);
    });

    /**
     * #258: Mecha-King Ghidorah EBP02-068 in P1's hand (its rank lowered, so it can be played
     * anywhere: the test is where), P1's monster in `mine`, the opponent's in `theirs`.
     */
    function mechaKing(mine: ZoneNumber, theirs: ZoneNumber) {
      const { state, p1 } = withGodzilla1995();
      p1.hand = [];
      p1.monsterPosition = mine;
      (state.players[1] as PlayerState).monsterPosition = theirs;
      const card = add(state, { ...real("EBP02-068"), rank: 1 }, "P1");
      p1.hand.push(card);
      const zonesLeft = () => {
        const legal = getLegalActions(state, "P1");
        const dead = cardRulesDead(state, legal, "P1");
        return legal
          .filter(
            (a) =>
              a.type === "playBattle" &&
              a.cardInstanceId === card.instanceId &&
              !dead.has(a),
          )
          .map((a) => (a.type === "playBattle" ? a.zone : 0))
          .sort();
      };
      return { state, p1, zonesLeft };
    }

    it("#258, 4.4.5.5: Mecha-King goes in the opponent's monster column (their zone 4 faces your zone 2)", () => {
      expect(mechaKing(5, 4).zonesLeft()).toEqual([2]);
      // Their zone 5 faces your zone 1 (in their zone 6, your open zone 8 would come first: rule 7).
      expect(mechaKing(4, 5).zonesLeft()).toEqual([1]);
    });

    it("#247: Mechagodzilla (1993) ESD02-012's column bonus (+3000) counts too: it goes in the opponent's monster column", () => {
      const { state, p1 } = withGodzilla1995();
      p1.hand = [];
      p1.monsterPosition = 7;
      (state.players[1] as PlayerState).monsterPosition = 3;
      const card = add(state, { ...real("ESD02-012"), rank: 1 }, "P1");
      p1.hand.push(card);
      const legal = getLegalActions(state, "P1");
      const dead = cardRulesDead(state, legal, "P1");
      // Their zone 3 faces your 3 and 8; 8 is straight ahead of your monster in 7.
      expect(
        legal
          .filter((a) => a.type === "playBattle" && !dead.has(a))
          .map((a) => (a.type === "playBattle" ? a.zone : 0)),
      ).toEqual([3]);
    });

    it("#258: with the column out of reach (their monster in zone 1 faces your 5 and 6: your monster's zone and the one straight ahead), zone 1 or 2", () => {
      expect(mechaKing(5, 1).zonesLeft()).toEqual([1, 2]);
    });

    it("#258: never the zone straight ahead of your own monster; an empty zone before stacking", () => {
      // Their monster in zone 3 faces your 3 and 8; yours in 7, so 8 is straight ahead: zone 3.
      expect(mechaKing(7, 3).zonesLeft()).toEqual([3]);
      // Zone 1 holds your card: with the column out of reach, empty zone 2 over stacking on it.
      const stacked = mechaKing(5, 1);
      stacked.p1.zones[1] = [[add(stacked.state, real("ESD01-016"), "P1")]];
      expect(stacked.zonesLeft()).toEqual([2]);
    });

    it("#259: King Ghidorah (1998) EBP03-063 plays itself from the discard pile, read from its ability data", () => {
      expect(recursFromDiscard("EBP03-063")).toBe(true);
      expect(recursFromDiscard("EBP02-068")).toBe(false);
      expect(recursFromDiscard("ESD01-016")).toBe(false);
    });

    it("#259: from the hand, a recurring card goes in an empty zone, not on your own card", () => {
      const { state, p1 } = withGodzilla1995();
      // Rank 1, so it can be played anywhere (8.2.1): the test is where.
      p1.hand = [add(state, { ...real("EBP03-063"), rank: 1 }, "P1")];
      p1.zones[1] = [[add(state, real("ESD01-016"), "P1")]];
      const legal = getLegalActions(state, "P1");
      const dead = cardRulesDead(state, legal, "P1");
      const plays = legal.filter((a) => a.type === "playBattle");
      expect(plays.length).toBeGreaterThan(1);
      // Zone 1 holds your own card; zones 7 and 8 are your monster's path (zone 6: rule 21); zone
      // 5 is behind it (rule 25).
      for (const a of plays)
        if (a.type === "playBattle")
          expect(dead.has(a)).toBe(
            a.zone === 1 || a.zone === 5 || a.zone === 7 || a.zone === 8,
          );
    });

    it("#259, 7.2.3: with its monster card played (zone 4 or beyond), it comes back from the discard: No is left out while a zone is empty", () => {
      const { state, p1 } = withGodzilla1995();
      p1.hand = [add(state, real("ESD01-007"), "P1")];
      p1.discard.push(add(state, real("EBP03-063"), "P1"));
      let s = state;
      const play = getLegalActions(s, "P1").find(
        (a) => a.type === "playMonster",
      )!;
      s = advanceToDecision(applyAction(s, play));
      // Its [enter] and the King Ghidorah card's ask may come in either order: answer up to it.
      for (let i = 0; i < 5 && s.pendingChoice?.kind !== "confirm"; i++) {
        const next = getLegalActions(s, "P1").find((a) => a.type === "choose");
        if (!next) break;
        s = advanceToDecision(applyAction(s, next));
      }
      expect(s.pendingChoice).toMatchObject({ kind: "confirm" });
      const legal = getLegalActions(s, "P1");
      const dead = cardRulesDead(s, legal, "P1");
      const answer = (id: string) =>
        legal.find((a) => a.type === "choose" && a.optionId === id)!;
      expect(dead.has(answer("no"))).toBe(true);
      expect(dead.has(answer("yes"))).toBe(false);
    });

    it("#259, 5.12: a destroy of the opponent's cards leaves their recurring King Ghidorah (1998) while another target is there", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      p1.hand = [add(state, real("EBP02-018"), "P1")];
      p1.rage = 2;
      // Low ranks, so neither breaks 11.3 where it stands (the rule reads the ability, not the rank).
      const kg = add(state, { ...real("EBP03-063"), rank: 1 }, "P2");
      const other = add(state, { ...real("ESD02-011"), rank: 1 }, "P2");
      // Their monster in zone 5, clear of both cards (11.3).
      opp.monsterPosition = 5;
      opp.zones[1] = [[kg]];
      opp.zones[2] = [[other]];
      let s = state;
      const activate = getLegalActions(s, "P1").find(
        (a) => a.type === "activateStrategy",
      )!;
      s = advanceToDecision(applyAction(s, activate));
      expect(s.pendingChoice?.kind).toBe("target");
      const legal = getLegalActions(s, "P1");
      const dead = cardRulesDead(s, legal, "P1");
      const target = (id: string) =>
        legal.find((a) => a.type === "choose" && a.optionId === id)!;
      expect(dead.has(target(kg.instanceId))).toBe(true);
      expect(dead.has(target(other.instanceId))).toBe(false);
    });

    /**
     * #254: Godzilla vs. Destoroyah EBP01-062 (+10,000 total counter power with a Destoroyah battle
     * card in your zones) in hand, Destoroyah Perfect Form EBP01-060 in your zone 1, and a battle
     * card in zone 2 worth `extra` more than the counter power needs to reach the threat.
     */
    function destoroyah(extra: number) {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      p1.hand = [add(state, real("EBP01-062"), "P1")];
      p1.zones[1] = [[add(state, real("EBP01-060"), "P1")]];
      // A threat well above the board's counter power (3.4.5: +5,000 per rage).
      opp.rage = 6;
      const need = getThreat(state, opp.id) - counterPowerOf(state, p1);
      expect(need).toBeGreaterThan(20000);
      p1.zones[2] = [
        [
          add(
            state,
            {
              ...real("ESD02-011"),
              rank: 1,
              counterOrThreat: Math.max(0, need + extra),
            },
            "P1",
          ),
        ],
      ];
      const legal = getLegalActions(state, "P1");
      const play = legal.find((a) => a.type === "activateStrategy");
      if (!play) throw new Error("no activation");
      return cardRulesDead(state, legal, "P1").has(play);
    }

    it("#254, 7.4.3: Godzilla vs. Destoroyah is kept while the counter is already made without it", () => {
      expect(destoroyah(0)).toBe(true);
    });

    it("#254: it's played when its +10,000 makes the counter", () => {
      expect(destoroyah(-5000)).toBe(false);
    });

    it("#254: it's kept when even with it the counter isn't made", () => {
      expect(destoroyah(-20000)).toBe(true);
    });

    /** A decklist with `monsters` monster cards in its 50-card main deck. */
    const deckWith = (monsters: number): Decklist => ({
      monsterDeck: [],
      mainDeck: [
        ...Array.from({ length: monsters }, () => real("ESD01-004")),
        ...Array.from({ length: 50 - monsters }, () => real("ESD01-016")),
      ],
    });

    it("#248: a slow counter deck has 4 or fewer monster cards in its main deck (the Tangler the bot played in #248 has 4)", () => {
      expect(slowCounterDeck(deckWith(4))).toBe(true);
      expect(slowCounterDeck(deckWith(5))).toBe(false);
      expect(slowCounterDeck(undefined)).toBe(false);
    });

    it("#248, 8.6: a slow counter deck doesn't invade, unless the invasion wins now", () => {
      const { state, p1 } = withGodzilla1995();
      p1.hand = [add(state, real("ESD01-016"), "P1")];
      p1.monsterPosition = 2;
      const invasions = () => {
        const legal = getLegalActions(state, "P1");
        return { legal, invade: legal.filter((a) => a.type === "invade") };
      };
      const early = invasions();
      expect(early.invade.length).toBeGreaterThan(0);
      for (const a of early.invade) {
        expect(
          cardRulesDead(state, early.legal, "P1", deckWith(4)).has(a),
        ).toBe(true);
        expect(
          cardRulesDead(state, early.legal, "P1", deckWith(20)).has(a),
        ).toBe(false);
      }
      // In zone 8 with the opponent's zone 8 open, the invasion wins (5.13.1.1.2): it stays.
      p1.monsterPosition = 8;
      (state.players[1] as PlayerState).zones[8] = [];
      const winning = invasions();
      expect(winning.invade.length).toBeGreaterThan(0);
      for (const a of winning.invade)
        expect(
          cardRulesDead(state, winning.legal, "P1", deckWith(4)).has(a),
        ).toBe(false);
    });

    it("rule 29 (#314, a tester's record 14874e56, move 2): a Tangler deck (Godzilla (2002) EBP03-014 and EBP03-015, Entangling Fear EBP04-081) doesn't invade before its own turn 4; from turn 4 it may", () => {
      const tangler: Decklist = {
        monsterDeck: ["EBP03-014", "EBP03-015", "EPR-020", "EBP03-013"].map(
          real,
        ),
        mainDeck: [
          real("EBP04-081"),
          ...Array.from({ length: 49 }, () => real("ESD01-004")),
        ],
      };
      expect(tanglerDeck(tangler)).toBe(true);
      // Monster X's Entangling Fear alone isn't a Tangler: no Godzilla (2002) monster deck.
      expect(tanglerDeck({ ...tangler, monsterDeck: [] })).toBe(false);
      const { state, p1 } = withGodzilla1995();
      p1.hand = [add(state, real("ESD01-016"), "P1")];
      p1.monsterPosition = 2;
      const invadesAt = (turn: number) => {
        state.turn = turn;
        const legal = getLegalActions(state, "P1");
        const invade = legal.filter((a) => a.type === "invade");
        expect(invade.length).toBeGreaterThan(0);
        return {
          on: invade.map((a) =>
            cardRulesDead(state, legal, "P1", tangler).has(a),
          ),
          off: invade.map((a) =>
            cardRulesDead(state, legal, "P1", tangler, {
              tanglerEarly: false,
            }).has(a),
          ),
        };
      };
      // Its own turn 2 (game turn 3 or 4): left out; `tanglerEarly: false` (the control) keeps it.
      const early = invadesAt(3);
      for (const d of early.on) expect(d).toBe(true);
      for (const d of early.off) expect(d).toBe(false);
      // Its own turn 4 (game turn 7): it may invade.
      for (const d of invadesAt(7).on) expect(d).toBe(false);
    });

    /**
     * #265: your zone 8 open, the opponent's monster in their zone 7; in hand Godzilla Against
     * Mechagodzilla EBP01-073 (playable with 8 or more monster cards in your discard pile) and two
     * rank IV Godzilla monster cards; 6 monster cards in your discard pile.
     */
    function exposed() {
      const { state, p1 } = withGodzilla1995();
      (state.players[1] as PlayerState).monsterPosition = 7;
      p1.hand = [
        add(state, real("EBP01-073"), "P1"),
        add(state, real("ESD01-007"), "P1"),
        add(state, real("EBP03-004"), "P1"),
      ];
      for (let i = 0; i < 6; i++)
        p1.discard.push(add(state, real("EBP01-002"), "P1"));
      return { state, p1 };
    }

    it("#265: with zone 8 open and their monster in reach, the plays that lead to a block are found (two rage discards, then Godzilla Against Mechagodzilla); passing is left out", () => {
      const { state } = exposed();
      const legal = getLegalActions(state, "P1");
      const blocks = blockingPlays(state, legal, "P1");
      expect([...blocks].map((a) => a.type)).toEqual(["gainRage", "gainRage"]);
      const dead = cardRulesDead(state, legal, "P1");
      for (const a of legal)
        if (a.type === "pass") expect(dead.has(a)).toBe(true);
      for (const a of blocks) expect(dead.has(a)).toBe(false);
    });

    it("#265: Hard takes a block even when play rule 2 keeps those monster cards (Level 100 passed in the report)", () => {
      const { state } = exposed();
      const action = decide(
        botInput(state, "P1", LISTS_265, seededRng("block"), {
          ...difficultySettings(PRESETS.hard),
          iterations: 60,
          maxMs: 1e9,
          blunder: 0,
          // The block alone: with #528's `counterInvadeFirst`, an invasion here leads to the
          // counter, which rule 7 takes first (#305).
          counterInvadeFirst: 0,
        }),
      ).action;
      expect(action.type).toBe("gainRage");
    });

    it("#265: with no threat (their monster in zone 4) or zone 8 already blocked, nothing is forced", () => {
      const far = exposed();
      (far.state.players[1] as PlayerState).monsterPosition = 4;
      expect(
        blockingPlays(far.state, getLegalActions(far.state, "P1"), "P1").size,
      ).toBe(0);
      const held = exposed();
      held.p1.zones[8] = [[add(held.state, real("ESD02-011"), "P1")]];
      expect(
        blockingPlays(held.state, getLegalActions(held.state, "P1"), "P1").size,
      ).toBe(0);
    });

    describe("`rule7Lethal` (Paul, Dec 6): the block is forced only against an invasion that can win next turn", () => {
      /** `exposed()` with their monster at `at` and only `cards` in their hand, no deck or board. */
      const threat = (at: number, cards: string[]) => {
        const t = exposed();
        const opp = t.state.players[1] as PlayerState;
        opp.monsterPosition = at as PlayerState["monsterPosition"];
        opp.deck = [];
        // A monster card left in their monster deck (King Ghidorah (1964) EBP02-045, no advance),
        // so rule 36's final counter stays out of it.
        opp.monsterDeck = [add(t.state, real("EBP02-045"), "P2")];
        opp.zones = Object.fromEntries(
          Object.keys(opp.zones).map((z) => [z, []]),
        ) as unknown as PlayerState["zones"];
        opp.hand = cards.map((n) => add(t.state, real(n), "P2"));
        return t;
      };
      const forced = (state: GameState, on: boolean) => {
        const legal = getLegalActions(state, "P1");
        // The block alone: rule 20's way to the counter (also traced as rule 7) is left out.
        const dead = cardRulesDead(state, legal, "P1", undefined, {
          rule7Lethal: on,
          counterAlways: false,
          counterFirst: false,
        });
        return legal.some((a) => a.type === "pass" && dead.has(a));
      };
      // Godzilla vs. Mechagodzilla EBP01-028: invasion icon 1. Jet Jaguar (2024) EBP01-026: icon 2.
      it("their monster at zone 8: any paid card wins (5.13.1.1.2), so the bot still blocks", () => {
        const { state } = threat(8, ["EBP01-028"]);
        expect(invasionWinsNextTurn(state, "P1")).toBe(true);
        expect(forced(state, true)).toBe(true);
      });

      it("at zone 7 with a 2-zone invasion card possible for them (8.6.1.2): still blocks", () => {
        const { state } = threat(7, ["EBP01-026"]);
        expect(invasionWinsNextTurn(state, "P1")).toBe(true);
        expect(forced(state, true)).toBe(true);
      });

      it("at zone 7 with only 1-zone cards, or at zone 6: no invasion can win next turn, so other plays stay (the switch off forces the block, as before)", () => {
        const seven = threat(7, ["EBP01-028"]);
        expect(invasionWinsNextTurn(seven.state, "P1")).toBe(false);
        expect(forced(seven.state, true)).toBe(false);
        expect(forced(seven.state, false)).toBe(true);
        const six = threat(6, ["EBP01-026"]);
        expect(invasionWinsNextTurn(six.state, "P1")).toBe(false);
        expect(forced(six.state, true)).toBe(false);
      });
    });

    it("#272: Godzilla, King of the Monsters EBP01-075 (protected in zones 1-5) goes in zones 1-5 when it can", () => {
      const { state, p1 } = withGodzilla1995();
      // Their monster far back, so your zone 8 isn't threatened (rule 7 stays out of it).
      (state.players[1] as PlayerState).monsterPosition = 3;
      p1.monsterPosition = 6;
      const card = add(state, { ...real("EBP01-075"), rank: 1 }, "P1");
      p1.hand = [card];
      const legal = getLegalActions(state, "P1");
      const dead = cardRulesDead(state, legal, "P1");
      const left = legal
        .filter((a) => a.type === "playBattle" && !dead.has(a))
        .map((a) => (a.type === "playBattle" ? a.zone : 0))
        .sort();
      expect(left.length).toBeGreaterThan(0);
      for (const z of left) expect(z).toBeLessThanOrEqual(5);
      expect(legal.some((a) => a.type === "playBattle" && a.zone === 7)).toBe(
        true,
      );
    });

    it("#274: under threat, with Godzilla, King of the Monsters (+3000 per rage) on the board, the rage discards that make the counter are freed from play rule 2's holds", () => {
      const { state, p1 } = exposed();
      // Zone 8 already blocked, so it's the counter that matters, not rule 7.
      p1.zones[8] = [
        [
          add(
            state,
            { ...real("ESD02-011"), rank: 1, counterOrThreat: 0 },
            "P1",
          ),
        ],
      ];
      p1.zones[1] = [[add(state, { ...real("EBP01-075"), rank: 1 }, "P1")]];
      p1.hand = p1.hand.filter(
        (c) => state.cards[c.cardId]?.type === "Monster",
      );
      const opp = state.players[1] as PlayerState;
      // A big threat, then counter power filled to 4000 short: two more rage (+6000 on
      // EBP01-075, 3000 each) make the counter.
      opp.rage = 0;
      while (getThreat(state, opp.id) - counterPowerOf(state, p1) < 10000)
        opp.rage++;
      const filler = add(
        state,
        { ...real("ESD01-008"), rank: 1, counterOrThreat: 0 },
        "P1",
      );
      p1.zones[2] = [[filler]];
      // The filler's printed counter power, set so the counter is 4000 short (its own bonuses
      // counted as they stand).
      const short = getThreat(state, opp.id) - counterPowerOf(state, p1) - 4000;
      const setFiller = (value: number) => {
        state.cards = {
          ...state.cards,
          [filler.cardId]: {
            ...(state.cards[filler.cardId] as Card),
            counterOrThreat: value,
          },
        };
      };
      // A card with no ability: its printed counter power is all it adds.
      setFiller(short);
      const gap = getThreat(state, opp.id) - counterPowerOf(state, p1);
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThanOrEqual(6000);
      const legal = getLegalActions(state, "P1");
      const rescued = rescuedPlays(state, legal, "P1");
      // The rage discards (and a monster play, +1 rage by 8.5.1.1) are ways to make it.
      expect([...rescued].some((a) => a.type === "gainRage")).toBe(true);
      expect(
        [...rescued].every(
          (a) => a.type === "gainRage" || a.type === "playMonster",
        ),
      ).toBe(true);
    });

    it("#275: Godzilla Landing EBP01-030 (advances the opponent's monster) waits when nothing then makes the counter or blocks zone 8; with zone 8 blocked it may go", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      opp.monsterPosition = 6;
      opp.rage = 6;
      p1.hand = [add(state, real("EBP01-030"), "P1")];
      const activation = () => {
        const legal = getLegalActions(state, "P1");
        const a = legal.find((x) => x.type === "activateStrategy");
        if (!a) throw new Error("Godzilla Landing can't be activated here");
        return cardRulesDead(state, legal, "P1").has(a);
      };
      expect(activation()).toBe(true);
      p1.zones[8] = [[add(state, { ...real("ESD01-008"), rank: 1 }, "P1")]];
      expect(activation()).toBe(false);
    });

    /**
     * Nov 12: the opponent's King Ghidorah (1991) EBP02-047 monster in their zone 6; your
     * zone 8 held by a rank 4 battle card; Mechagodzilla (1993) ESD02-012 (rank 7) in hand.
     */
    function versusKingGhidorah(trait: "King Ghidorah" | "Godzilla") {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      opp.invadingMonsterZone.push(
        add(
          state,
          trait === "King Ghidorah" ? real("EBP02-047") : real("ESD02-004"),
          "P2",
        ),
      );
      opp.monsterPosition = 7;
      p1.zones[8] = [[add(state, { ...real("ESD01-008"), rank: 4 }, "P1")]];
      p1.hand = [add(state, real("ESD02-012"), "P1")];
      return state;
    }

    it("rule 11 (Nov 12): against a green opponent (it can run Godzilla vs. King Ghidorah) in reach of zone 7, a rank 4 zone 8 blocker doesn't count: a rank 7+ one is looked for", () => {
      const kg = versusKingGhidorah("King Ghidorah");
      expect(
        blockingPlays(kg, getLegalActions(kg, "P1"), "P1").size,
      ).toBeGreaterThan(0);
      // Against a blue monster (no Godzilla vs. King Ghidorah), the rank 4 blocker holds.
      const other = versusKingGhidorah("Godzilla");
      expect(
        blockingPlays(other, getLegalActions(other, "P1"), "P1").size,
      ).toBe(0);
    });

    it("#801 (`blockAnyRank`): with card rule 11's rank 7 blocker out of reach and their green monster's invasion next turn able to win (5.13.1.1.2), a lower rank block is still forced (rule 7 over rule 17); off, none is", () => {
      const kg = versusKingGhidorah("King Ghidorah");
      const p1 = kg.players[0] as PlayerState;
      (kg.players[1] as PlayerState).monsterPosition = 8;
      p1.zones[8] = [];
      // No rank 7 card: a rank 4 battle card is all there is (8.2.1: playable into zone 8).
      p1.hand = [add(kg, { ...real("ESD01-008"), rank: 4 }, "P1")];
      const legal = getLegalActions(kg, "P1");
      const zone8 = legal.filter(
        (a) => a.type === "playBattle" && a.zone === 8,
      );
      expect(zone8.length).toBeGreaterThan(0);
      expect(invasionWinsNextTurn(kg, "P1")).toBe(true);
      const ways = blockingPlays(kg, legal, "P1");
      for (const a of zone8) expect(ways.has(a)).toBe(true);
      const dead = cardRulesDead(kg, legal, "P1");
      for (const a of zone8) expect(dead.has(a)).toBe(false);
      for (const a of legal)
        if (a.type === "pass") expect(dead.has(a)).toBe(true);
      // Off (the control): no block is found, as before.
      expect(blockingPlays(kg, legal, "P1", { blockAnyRank: false }).size).toBe(
        0,
      );
    });

    it("#801: with a rank 7 blocker reachable, card rule 11 still picks it, not the lower one", () => {
      const kg = versusKingGhidorah("King Ghidorah");
      const p1 = kg.players[0] as PlayerState;
      (kg.players[1] as PlayerState).monsterPosition = 8;
      p1.zones[8] = [];
      const low = add(kg, { ...real("ESD01-008"), rank: 4 }, "P1");
      p1.hand.push(low);
      const legal = getLegalActions(kg, "P1");
      const ways = blockingPlays(kg, legal, "P1");
      expect(ways.size).toBeGreaterThan(0);
      // Rule 11's own search found ways (each ends with the rank 7 card in zone 8), so the
      // fallback isn't used: the same ways with the switch off.
      const off = blockingPlays(kg, legal, "P1", { blockAnyRank: false });
      expect([...ways]).toEqual([...off]);
      // The low card alone in zone 8 isn't a way of its own here.
      const alone = advanceToDecision(
        applyAction(
          kg,
          legal.find(
            (a) =>
              a.type === "playBattle" &&
              a.cardInstanceId === low.instanceId &&
              a.zone === 8,
          )!,
        ),
      );
      expect((alone.players[0] as PlayerState).zones[8].length).toBeGreaterThan(
        0,
      );
      expect(
        blockingPlays(alone, getLegalActions(alone, "P1"), "P1").size,
      ).toBeGreaterThan(0);
    });

    /** #310: Entangling Fear EBP04-081 in hand, and another one already in a strategy zone or not. */
    function entangled(inPlay: boolean) {
      const { state, p1 } = withGodzilla1995();
      (state.players[1] as PlayerState).monsterPosition = 6;
      if (inPlay)
        p1.strategyZones[0] = [
          {
            card: add(state, real("EBP04-081"), "P1"),
            placedOnTurn: state.turn,
          },
        ];
      const fear = add(state, real("EBP04-081"), "P1");
      p1.hand = [fear];
      const legal = getLegalActions(state, "P1");
      const activate = legal.filter(
        (a) =>
          a.type === "activateStrategy" && a.cardInstanceId === fear.instanceId,
      );
      return { state, legal, activate };
    }

    it("#310: a second Entangling Fear EBP04-081 isn't activated while the first already stops your monster advancing and invading (10.8)", () => {
      const { state, legal, activate } = entangled(true);
      const top = (state.players[0] as PlayerState).invadingMonsterZone.at(-1)!;
      expect(hasFlag(state, top, "cannotAdvance")).toBe(true);
      expect(hasFlag(state, top, "cannotInvade")).toBe(true);
      expect(activate.length).toBeGreaterThan(0);
      const dead = cardRulesDead(state, legal, "P1");
      for (const a of activate) expect(dead.has(a)).toBe(true);
    });

    it("#310: with no Entangling Fear in force, rule 19 leaves the first one playable", () => {
      const { state, legal, activate } = entangled(false);
      const top = (state.players[0] as PlayerState).invadingMonsterZone.at(-1)!;
      expect(hasFlag(state, top, "cannotInvade")).toBe(false);
      expect(activate.length).toBeGreaterThan(0);
      const dead = cardRulesDead(state, legal, "P1");
      for (const a of activate) expect(dead.has(a)).toBe(false);
    });

    /**
     * #305 (bfddc4d4 at 47): the opponent's King Ghidorah (1991) EBP02-047 monster in their
     * zone 8; your zone 8 held only by Godzilla (2023) ESC01-004 (under rank 7, so rule 11
     * doesn't count it); Godzilla, King of the Monsters EBP01-075 in hand and 4 rage (+3,000 counter
     * power per rage). The opponent's rage sets their threat between the two totals.
     */
    function exactCounter() {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      opp.invadingMonsterZone.push(add(state, real("EBP02-047"), "P2"));
      opp.monsterPosition = 8;
      p1.zones[8] = [[add(state, real("ESC01-004"), "P1")]];
      // At its printed rank (rule 11's rank 7 blocker): playable with their monster in zone 8 (8.2.1).
      const king = add(state, real("EBP01-075"), "P1");
      p1.hand = [king];
      p1.rage = 4;
      const after = (zone: 1 | 8) => {
        const s = advanceToDecision(
          applyAction(state, {
            type: "playBattle",
            player: "P1",
            cardInstanceId: king.instanceId,
            zone,
          }),
        );
        return counterPowerOf(s, s.players[0] as PlayerState);
      };
      // Their threat as high as the King's total outside zone 8 reaches (rage adds 5,000 a point).
      const target = after(1);
      opp.rage = 0;
      while (getThreat(state, "P2") <= target) opp.rage += 1;
      opp.rage -= 1;
      return { state, king, inZone1: target, inZone8: after(8) };
    }

    it("#305: with the exact counter in reach, rule 7 takes the counter, not the zone 8 block that covers your own card (7.4.2, 7.4.3)", () => {
      const { state, king, inZone1, inZone8 } = exactCounter();
      // The setup: zone 1 makes the counter; zone 8 (on top of Godzilla (2023)) doesn't.
      expect(getThreat(state, "P2")).toBeLessThanOrEqual(inZone1);
      expect(getThreat(state, "P2")).toBeGreaterThan(inZone8);
      const legal = getLegalActions(state, "P1");
      expect(blockingPlays(state, legal, "P1").size).toBeGreaterThan(0);
      const dead = cardRulesDead(state, legal, "P1");
      const play = (zone: number) =>
        legal.find(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === king.instanceId &&
            a.zone === zone,
        )!;
      expect(dead.has(play(8))).toBe(true);
      expect(dead.has(play(1))).toBe(false);
      for (const a of legal)
        if (a.type === "pass") expect(dead.has(a)).toBe(true);
      expect(rescuedPlays(state, legal, "P1").has(play(8))).toBe(false);
      // `counterFirst: false` (the measurement's control) is the old rule 7: the block is taken.
      const old = cardRulesDead(state, legal, "P1", undefined, {
        counterFirst: false,
      });
      expect(old.has(play(1))).toBe(true);
      expect(old.has(play(8))).toBe(false);
    });

    it("#582: rule 7 reports to the trace the moves it removes, not only the ones it keeps (the #305 position: passing is removed)", () => {
      const { state } = exactCounter();
      const legal = getLegalActions(state, "P1");
      const sink = traceSink();
      const dead = cardRulesDead(state, legal, "P1", undefined, {}, sink);
      const of = (effect: string) =>
        sink.notes
          .filter((n) => n.id === "card rule 7" && n.effect === effect)
          .flatMap((n) => n.actions);
      const forced = of("forced");
      const removed = of("removed");
      expect(forced.length).toBeGreaterThan(0);
      // Passing is among the moves rule 7 removes, and it's named.
      const pass = legal.find((a) => a.type === "pass")!;
      expect(dead.has(pass)).toBe(true);
      expect(removed).toContain(pass);
      // Every move it names is removed, and none of the moves it keeps is named.
      for (const a of removed) expect(dead.has(a)).toBe(true);
      for (const a of forced) expect(removed).not.toContain(a);
    });

    it("#621 (`rule7Rage`, a tester's record a253cfd6 move 39): while rule 7 forces an invasion, raging with the monster card it would pay with (+5,000 threat, 3.4.5) stays; with the switch off, rule 7 removes it", () => {
      const position = JSON.parse(
        readFileSync(
          new URL(
            "../../../tools/bots/positions/heisei-621-at-39.json",
            import.meta.url,
          ),
          "utf8",
        ),
      ) as { record: GameRecord };
      const state = replayAll(position.record).at(-1) as GameState;
      const me = state.turnPlayer as PlayerId;
      const legal = getLegalActions(state, me);
      const rage = legal.find(
        (a) =>
          a.type === "gainRage" &&
          state.cards[
            state.players
              .find((p) => p.id === me)!
              .hand.find((h) => h.instanceId === a.cardInstanceId)!.cardId
          ]?.deckCardNumber === "ESD02-003",
      );
      if (!rage) throw new Error("no rage discard of Godzilla (1992)");
      // #829 (`counterShortFirst`) finds a two-play way here (Battra (Imago) and a second play),
      // so rule 7 forces plays, not an invasion; off, for the invasion this test is about.
      const options = { rule7Lethal: false, counterShortFirst: false };
      expect(
        cardRulesDead(state, legal, me, undefined, options).has(rage),
      ).toBe(false);
      expect(
        cardRulesDead(state, legal, me, undefined, {
          ...options,
          rule7Rage: false,
        }).has(rage),
      ).toBe(true);
    });

    it("#305: with the counter already made, rule 7 forces no block (a second King over your Godzilla (2023) would undo it)", () => {
      const { state, king } = exactCounter();
      const after = advanceToDecision(
        applyAction(state, {
          type: "playBattle",
          player: "P1",
          cardInstanceId: king.instanceId,
          zone: 1,
        }),
      );
      (after.players[0] as PlayerState).hand.push(
        add(after, real("EBP01-075"), "P1"),
      );
      expect(
        counterPowerOf(after, after.players[0] as PlayerState),
      ).toBeGreaterThanOrEqual(getThreat(after, "P2"));
      expect(
        blockingPlays(after, getLegalActions(after, "P1"), "P1").size,
      ).toBe(0);
    });

    it("#305: Hard plays the King outside zone 8 and makes the counter (Level 100 covered its Godzilla (2023) in the report)", () => {
      const { state } = exactCounter();
      const action = decide(
        botInput(state, "P1", LISTS_305, seededRng("exact"), {
          ...difficultySettings(PRESETS.hard),
          iterations: 60,
          maxMs: 1e9,
          blunder: 0,
        }),
      ).action;
      expect(action.type).toBe("playBattle");
      expect(action.type === "playBattle" && action.zone).not.toBe(8);
    });

    /**
     * #305 ("I do not believe the bot possesses the ability to calculate counterpower as a
     * result of rage-related boosts correctly"): the bot's counter check (`counters`, used by rules
     * 7, 9 and 10) reads the same total as the engine's counter check (7.4.2, 7.4.3), for each card
     * whose counter power scales with rage. The engine's check is read from its log after a pass.
     */
    function engineCheck(state: GameState) {
      const p1 = state.players[0] as PlayerState;
      const bot = {
        total: counterPowerOf(state, p1),
        made: counters(state, "P1"),
      };
      const after = advanceToDecision(
        applyAction(state, { type: "pass", player: "P1" }),
      );
      const check = [...after.log]
        .reverse()
        .find((e) => e.type === "counterCheck" && e.player === "P1");
      expect(check?.payload["rule"]).toBe("7.4.3");
      return {
        bot,
        engine: {
          total: check?.payload["total"],
          made: check?.payload["countered"],
        },
      };
    }

    /** Their King Ghidorah (1991) EBP02-047 in their zone 8; `card` in your `zone`. */
    function rageCard(
      number: string,
      zone: ZoneNumber,
      rage: { own: number; theirs: number },
    ) {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      opp.invadingMonsterZone.push(add(state, real("EBP02-047"), "P2"));
      opp.monsterPosition = 8;
      opp.rage = rage.theirs;
      p1.rage = rage.own;
      p1.zones[zone] = [[add(state, real(number), "P1")]];
      return { state, p1 };
    }

    /** Your zone in the same column as their monster in their zone 8 (Super X2's condition). */
    const theirColumn = [1, 2, 3, 4, 5, 7, 8].find((z) =>
      sameColumn(
        { player: "P1", zone: z as ZoneNumber },
        { player: "P2", zone: 8 },
      ),
    ) as ZoneNumber;

    it.each([
      // [card, zone, the rage that changes it (own or theirs), below, at, counter power gained]
      ["EBP01-075", 1, "own", 2, 4, 6000], // Godzilla, King of the Monsters: +3000 per rage
      ["ESC01-004", 1, "own", 2, 3, 5000], // Godzilla (2023): +5000 at 3 or more rage
      ["EBP01-023", 1, "own", 1, 2, 3000], // Mechagodzilla (1975): +3000 at 2 or more rage
      ["EBP02-011", 1, "own", 1, 2, 3000], // Gabara: +3000 at 2 or more rage
      ["EBP01-056", theirColumn, "theirs", 0, 2, 6000], // Super X2: +3000 per their rage, in their column
      ["EBP03-053", theirColumn, "theirs", 0, 2, 6000], // Super Mechagodzilla: the same
    ] as const)(
      "#305: %s's rage-scaled counter power is the same in the bot's check and the engine's (7.4.2, 7.4.3)",
      (number, zone, which, below, at, gained) => {
        const totals = [below, at].map((r) => {
          const { state } = rageCard(number, zone, {
            own: which === "own" ? r : 0,
            theirs: which === "theirs" ? r : 0,
          });
          const { bot, engine } = engineCheck(state);
          expect(bot).toEqual(engine);
          return bot.total;
        });
        expect(totals[1]! - totals[0]!).toBe(gained);
      },
    );

    it("#305: City of Tokyo ESD01-010's boost to your other zone 8 battle card (+5000 at 2 or more rage) is the same in the bot's check and the engine's (7.4.2, 7.4.3)", () => {
      const totals = [1, 2].map((r) => {
        const { state, p1 } = rageCard("ESD01-010", 1, { own: r, theirs: 0 });
        p1.zones[8] = [[add(state, real("ESC01-004"), "P1")]];
        const { bot, engine } = engineCheck(state);
        expect(bot).toEqual(engine);
        return bot.total;
      });
      expect(totals[1]! - totals[0]!).toBe(5000);
    });

    it("#305: after a play that covers your own card (the King over Godzilla (2023) in zone 8), the bot's check and the engine's agree (7.4.2, 7.4.3)", () => {
      const { state, king } = exactCounter();
      const covered = advanceToDecision(
        applyAction(state, {
          type: "playBattle",
          player: "P1",
          cardInstanceId: king.instanceId,
          zone: 8,
        }),
      );
      const { bot, engine } = engineCheck(covered);
      expect(bot).toEqual(engine);
      expect(bot.made).toBe(false);
    });

    /**
     * Rule 20 (#324, #327): your zone 8 already blocked (rule 7 out of it) by a rank 4 battle card,
     * against a blue monster in their zone 8; the King EBP01-075 in hand makes the counter, with
     * their rage setting their threat between your total without it and with it.
     */
    function counterNoBlock(oppAt: ZoneNumber = 8) {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      opp.invadingMonsterZone.push(add(state, real("ESD02-004"), "P2"));
      opp.monsterPosition = oppAt;
      p1.zones[8] = [[add(state, { ...real("ESD01-008"), rank: 4 }, "P1")]];
      // Its printed rank 8 needs their monster in zone 8 (8.2.1); rank 1 elsewhere, as in #272's test.
      const king = add(
        state,
        oppAt === 8 ? real("EBP01-075") : { ...real("EBP01-075"), rank: 1 },
        "P1",
      );
      p1.hand = [king];
      opp.rage = 0;
      // Your total with the King in zone 1 (+3,000 per rage): enough rage to reach their threat.
      const withKing = () => {
        const s = advanceToDecision(
          applyAction(state, {
            type: "playBattle",
            player: "P1",
            cardInstanceId: king.instanceId,
            zone: 1,
          }),
        );
        return counterPowerOf(s, s.players[0] as PlayerState);
      };
      p1.rage = 0;
      while (withKing() < getThreat(state, "P2")) p1.rage += 1;
      // Their threat as high as that total reaches (rage adds 5,000 a point).
      const target = withKing();
      while (getThreat(state, "P2") + 5000 <= target) opp.rage += 1;
      return { state, king };
    }

    it("rule 20 (#324, #327): with zone 8 already blocked, a way to make the counter this turn is taken: passing is left out (7.4.3)", () => {
      const { state, king } = counterNoBlock();
      const p1 = state.players[0] as PlayerState;
      expect(counterPowerOf(state, p1)).toBeLessThan(getThreat(state, "P2"));
      const legal = getLegalActions(state, "P1");
      expect(blockingPlays(state, legal, "P1").size).toBe(0);
      const dead = cardRulesDead(state, legal, "P1");
      // The King in zone 1 makes it (zones 6 and 7 are rule 8's to leave out: its protection).
      const zone1 = legal.find(
        (a) =>
          a.type === "playBattle" &&
          a.cardInstanceId === king.instanceId &&
          a.zone === 1,
      );
      expect(zone1).toBeDefined();
      expect(dead.has(zone1!)).toBe(false);
      for (const a of legal)
        if (a.type === "pass") expect(dead.has(a)).toBe(true);
      // `counterAlways: false` (the paired check's control): passing stays.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        counterAlways: false,
      });
      for (const a of legal)
        if (a.type === "pass") expect(off.has(a)).toBe(false);
    });

    it("#807 (`counterWayMemory`): the way rule 7 found is remembered whole; its next step is forced at the decision it leads to, while it still reaches the counter; not on a changed board or in another game (7.4.3, 9.3)", () => {
      // Rule 20's board, one rage short: the way is two plays (a rage, the King in zone 1).
      const { state, king } = counterNoBlock();
      const p1 = state.players[0] as PlayerState;
      p1.rage -= 1;
      const fodder = add(state, real("ESD01-004"), "P1");
      p1.hand.push(fodder);
      forgetCounterWays();
      const legal = getLegalActions(state, "P1");
      const first = [...forcedPlays(state, legal, "P1", {})];
      expect(first.length).toBeGreaterThan(0);
      const s1 = advanceToDecision(applyAction(state, first[0]!));
      expect(counters(s1, "P1")).toBe(false);
      const legal1 = getLegalActions(s1, "P1");
      const next = [...rememberedCounterSteps(s1, legal1, "P1")];
      expect(next).toHaveLength(1);
      expect(counters(advanceToDecision(applyAction(s1, next[0]!)), "P1")).toBe(
        true,
      );
      // Asked again at the same decision (`rescuedPlays` does): the same step.
      expect([...rememberedCounterSteps(s1, legal1, "P1")]).toEqual(next);
      // The board changed (the step's card left the hand): not a decision the way leads to, so
      // nothing is forced from memory (rule 7 looks again).
      const changed = structuredClone(s1);
      const left = (next[0] as { cardInstanceId?: string }).cardInstanceId;
      const mine = changed.players[0] as PlayerState;
      mine.hand = mine.hand.filter((c) => c.instanceId !== left);
      expect(
        rememberedCounterSteps(changed, getLegalActions(changed, "P1"), "P1")
          .size,
      ).toBe(0);
      // The same game started again: its first decision isn't one the way leads to either, so
      // the game plays as it did the first time.
      expect(rememberedCounterSteps(state, legal, "P1").size).toBe(0);
      // Switch off: nothing is remembered.
      forgetCounterWays();
      forcedPlays(state, legal, "P1", { counterWayMemory: false });
      expect(rememberedCounterSteps(s1, legal1, "P1").size).toBe(0);
      expect([king.instanceId, fodder.instanceId]).toContain(
        (first[0] as { cardInstanceId?: string }).cardInstanceId,
      );
    });

    it("rule 20 (Nov 14): wherever their monster is (zone 3 here), a way to make the counter this turn is taken: passing is left out (7.4.3)", () => {
      const { state, king } = counterNoBlock(3);
      const legal = getLegalActions(state, "P1");
      const dead = cardRulesDead(state, legal, "P1");
      const zone1 = legal.find(
        (a) =>
          a.type === "playBattle" &&
          a.cardInstanceId === king.instanceId &&
          a.zone === 1,
      );
      expect(zone1).toBeDefined();
      expect(dead.has(zone1!)).toBe(false);
      for (const a of legal)
        if (a.type === "pass") expect(dead.has(a)).toBe(true);
    });

    it("rule 20, `kgCounterHold` (R-86 #669): against a deck with Thousand-Year Dragon King Ghidorah, the counter isn't forced while their invasion next turn can't win; passing stays (7.4.3)", () => {
      const { state, king } = counterNoBlock(3);
      const opp = state.players[1] as PlayerState;
      opp.monsterDeck.push(add(state, real("EBP03-029"), "P2"));
      const legal = getLegalActions(state, "P1");
      const on = cardRulesDead(state, legal, "P1");
      for (const a of legal)
        if (a.type === "pass") expect(on.has(a)).toBe(false);
      const zone1 = legal.find(
        (a) =>
          a.type === "playBattle" &&
          a.cardInstanceId === king.instanceId &&
          a.zone === 1,
      );
      expect(on.has(zone1!)).toBe(false);
      // Off (the control): rule 20 forces the counter again.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        kgCounterHold: false,
      });
      for (const a of legal)
        if (a.type === "pass") expect(off.has(a)).toBe(true);
    });

    it("rule 20, `kgCounterTake` (R-116 #798): `kgCounterHold` holds the counter only through turn 5; from turn 6 the way to it is taken again, passing left out (7.4.3)", () => {
      const at = (turn: number, options = {}) => {
        const { state } = counterNoBlock(3);
        const opp = state.players[1] as PlayerState;
        opp.monsterDeck.push(add(state, real("EBP03-029"), "P2"));
        state.turn = turn;
        const legal = getLegalActions(state, "P1");
        const dead = cardRulesDead(state, legal, "P1", undefined, options);
        return legal.filter((a) => a.type === "pass").map((a) => dead.has(a));
      };
      // Turn 5: still held, passing stays.
      for (const d of at(5)) expect(d).toBe(false);
      // Turn 8: taken, passing left out.
      expect(at(8).length).toBeGreaterThan(0);
      for (const d of at(8)) expect(d).toBe(true);
      // `kgCounterTake: false` (the control): held on turn 8 too.
      for (const d of at(8, { kgCounterTake: false })) expect(d).toBe(false);
    });

    it("rule 20: with the counter made, a play after which it isn't made any more is left out (Baby Godzilla over your King)", () => {
      const { state, king } = counterNoBlock();
      const made = advanceToDecision(
        applyAction(state, {
          type: "playBattle",
          player: "P1",
          cardInstanceId: king.instanceId,
          zone: 1,
        }),
      );
      const p1 = made.players[0] as PlayerState;
      expect(counterPowerOf(made, p1)).toBeGreaterThanOrEqual(
        getThreat(made, "P2"),
      );
      // Baby Godzilla EBP02-030 (rank 1, no counter power) on top of the King covers its power.
      const cover = add(made, real("EBP02-030"), "P1");
      p1.hand.push(cover);
      const legal = getLegalActions(made, "P1");
      const onTop = legal.find(
        (a) =>
          a.type === "playBattle" &&
          a.cardInstanceId === cover.instanceId &&
          a.zone === 1,
      );
      expect(onTop).toBeDefined();
      const dead = cardRulesDead(made, legal, "P1");
      expect(dead.has(onTop!)).toBe(true);
    });

    it("rule 21 (#304): a battle card isn't played into your own monster's next two zones (its advance or invasion crushes it, 11.3) while an empty zone off the path is legal", () => {
      const { state, p1 } = withGodzilla1995();
      // Your monster in zone 3: zones 4 and 5 are its path. Rank 1 GAM, playable anywhere (8.2.1).
      p1.monsterPosition = 3;
      const gam = add(state, { ...real("EBP01-073"), rank: 1 }, "P1");
      p1.hand = [gam];
      for (let i = 0; i < 8; i++)
        p1.discard.push(add(state, real("EBP01-002"), "P1"));
      const legal = getLegalActions(state, "P1");
      const plays = legal.filter(
        (a) => a.type === "playBattle" && a.cardInstanceId === gam.instanceId,
      );
      expect(plays.some((a) => a.type === "playBattle" && a.zone === 4)).toBe(
        true,
      );
      const dead = cardRulesDead(state, legal, "P1");
      for (const a of plays)
        if (a.type === "playBattle")
          expect(dead.has(a)).toBe(a.zone === 4 || a.zone === 5);
      // `ownPath: false` (the paired check's control): the path is open again.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        ownPath: false,
      });
      for (const a of plays) expect(off.has(a)).toBe(false);
    });

    it("rule 53 (#784, `pathFarFirst`): with no empty zone off your monster's path, a battle card isn't played into the zone right ahead of it (crushed at the end of this turn, 11.3) while the next path zone is open", () => {
      const { state, p1 } = withGodzilla1995();
      // Your monster in zone 3: zones 4 and 5 are its path; every other zone holds a card of yours.
      p1.monsterPosition = 3;
      for (const z of [1, 2, 6, 7, 8] as const)
        p1.zones[z] = [[add(state, real("EBP02-030"), "P1")]];
      p1.zones[4] = [];
      p1.zones[5] = [];
      const gam = add(state, { ...real("EBP01-073"), rank: 1 }, "P1");
      p1.hand = [gam];
      for (let i = 0; i < 8; i++)
        p1.discard.push(add(state, real("EBP01-002"), "P1"));
      const legal = getLegalActions(state, "P1");
      const into = (zone: number) =>
        legal.find(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === gam.instanceId &&
            a.zone === zone,
        );
      expect(into(4)).toBeDefined();
      expect(into(5)).toBeDefined();
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(into(4)!)).toBe(true);
      expect(dead.has(into(5)!)).toBe(false);
      // With zone 5 taken too, zone 4 is all that's left on the path, so it stays.
      p1.zones[5] = [[add(state, real("EBP02-030"), "P1")]];
      const legal2 = getLegalActions(state, "P1");
      const four = legal2.find(
        (a) =>
          a.type === "playBattle" &&
          a.cardInstanceId === gam.instanceId &&
          a.zone === 4,
      );
      expect(cardRulesDead(state, legal2, "P1").has(four!)).toBe(false);
      p1.zones[5] = [];
      // `pathFarFirst: false`: zone 4 is open again.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        pathFarFirst: false,
      });
      expect(off.has(into(4)!)).toBe(false);
    });

    it("rule 55 (#828, R-122, `gamResetSkip`): on your turn, Godzilla Against Mechagodzilla's rage reset (10.5.4) is left out while your counter already lands with their rage counted (7.4.3, 3.4.5); when the counter needs it, it stays", () => {
      const { state, p1 } = withGodzilla1995();
      const p2 = state.players[1] as PlayerState;
      // GAM up in zone 1 with nothing under it, monster cards in the discard pile to pay with.
      p1.monsterPosition = 7;
      p1.zones[1] = [[add(state, real("EBP01-073"), "P1")]];
      for (let i = 0; i < 8; i++)
        p1.discard.push(add(state, real("ESD01-004"), "P1"));
      p1.hand = [add(state, real("EBP01-002"), "P1")];
      p2.rage = 5;
      const invade = getLegalActions(state, "P1").find(
        (a) => a.type === "invade",
      );
      expect(invade).toBeDefined();
      let at = advanceToDecision(applyAction(state, invade!));
      // Another [invades] ability triggers too: GAM's reset goes first (standby order).
      for (let i = 0; i < 3 && at.pendingChoice?.kind === "standbyOrder"; i++) {
        const order = at.pendingChoice;
        const pick =
          order.options.find((o) => o.abilityId === "EBP01-073#invades-rage") ??
          order.options[0];
        at = advanceToDecision(
          applyAction(at, {
            type: "choose",
            player: "P1",
            choiceId: order.id,
            optionId: pick!.id,
          }),
        );
      }
      const choice = at.pendingChoice;
      expect(choice?.kind).toBe("confirm");
      expect(choice?.options.find((o) => o.id === "yes")?.abilityId).toBe(
        "EBP01-073#invades-rage",
      );
      const legal = getLegalActions(at, "P1");
      const yes = legal.find(
        (a) => a.type === "choose" && a.optionId === "yes",
      );
      const no = legal.find((a) => a.type === "choose" && a.optionId === "no");
      const me = at.players[0] as PlayerState;
      const them = at.players[1] as PlayerState;
      // Enough counter power for their threat with all 5 rage: the reset buys nothing.
      for (const z of [2, 3, 4, 5, 6, 8] as const)
        me.zones[z] = [[add(at, real("ESD02-013"), "P1")]];
      expect(counters(at, "P1")).toBe(true);
      const dead = cardRulesDead(at, legal, "P1");
      expect(dead.has(yes!)).toBe(true);
      expect(dead.has(no!)).toBe(false);
      // `gamResetSkip: false`: the search decides again.
      expect(
        cardRulesDead(at, legal, "P1", undefined, { gamResetSkip: false }).has(
          yes!,
        ),
      ).toBe(false);
      // Short of their threat with the rage, the reset may make the counter (#812): it stays.
      for (const z of [2, 3, 4, 5, 6, 8] as const) me.zones[z] = [];
      them.rage = 5;
      expect(counters(at, "P1")).toBe(false);
      expect(cardRulesDead(at, legal, "P1").has(yes!)).toBe(false);
    });

    it("rule 54 (#790, `mirrorPushPath`): in the Wrangler mirror, a battle card isn't played three zones ahead of your monster (their Godzilla Landing pushes it there, 5.13.1, and crushes the card, 11.3) while an empty zone off that path is legal", () => {
      const { state, p1 } = withGodzilla1995();
      const p2 = state.players[1] as PlayerState;
      // Your monster in zone 3: rule 21 keeps zones 4 and 5; a Landing push adds zone 6.
      p1.monsterPosition = 3;
      const gam = add(state, { ...real("EBP01-073"), rank: 1 }, "P1");
      p1.hand = [gam];
      for (let i = 0; i < 8; i++)
        p1.discard.push(add(state, real("EBP01-002"), "P1"));
      const into = (legal: readonly Action[], zone: number) =>
        legal.find(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === gam.instanceId &&
            a.zone === zone,
        );
      // Their monster a red Godzilla (1954) EBP01-001: the mirror.
      p2.invadingMonsterZone = [add(state, real("EBP01-001"), "P2")];
      const legal = getLegalActions(state, "P1");
      expect(into(legal, 6)).toBeDefined();
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(into(legal, 6)!)).toBe(true);
      expect(dead.has(into(legal, 7)!)).toBe(false);
      // `mirrorPushPath: false`: zone 6 is open again.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        mirrorPushPath: false,
      });
      expect(off.has(into(legal, 6)!)).toBe(false);
      // Against Monster X EBP04-031 (not a red Godzilla), zone 6 stays open.
      p2.invadingMonsterZone = [add(state, real("EBP04-031"), "P2")];
      const legal2 = getLegalActions(state, "P1");
      expect(cardRulesDead(state, legal2, "P1").has(into(legal2, 6)!)).toBe(
        false,
      );
    });

    it("rule 35 (#501, Paul's Heat Ray on a Kumonga in zone 8): a Heat Ray whose target scores under its 5,000 price is below price; at the price it isn't; a zone 8 card counts +5,000 only once your monster can reach it", () => {
      const score = (at: ZoneNumber, target: string, zone: ZoneNumber) => {
        const { state, p1 } = withGodzilla1995();
        const p2 = state.players[1] as PlayerState;
        // Your monster in zone 3: Heat Ray ESD01-016 destroys their battle cards in its column
        // (their zones 2, 3 and 8 on this board).
        p1.monsterPosition = at;
        for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
          p1.zones[z] = [];
          p2.zones[z] = [];
        }
        p2.zones[zone] = [[add(state, real(target), "P2")]];
        p1.hand = [add(state, real("ESD01-016"), "P1")];
        const legal = getLegalActions(state, "P1");
        const [v] = removalVerdicts(state, legal, "P1");
        return {
          v,
          below: removalBelowPrice(state, legal, "P1").length > 0,
        };
      };
      // Kumonga (2004) EBP04-056, 2000, in their zone 8 with your monster in zone 3: 2000 < 5000.
      const kumonga = score(3, "EBP04-056", 8);
      expect(kumonga.v).toMatchObject({
        card: "ESD01-016",
        score: 2000,
        price: 5000,
      });
      expect(kumonga.below).toBe(true);
      // Godzilla, King of the Monsters EBP01-075, 5000: at the price, it's spent.
      const king = score(3, "EBP01-075", 2);
      expect(king.v?.score).toBe(5000);
      expect(king.below).toBe(false);
      // Nothing in the column: a score of 0, below the price.
      expect(score(3, "EBP04-056", 5).v?.score).toBe(0);
    });

    it("rule 35, threat if left's cards (#501 gap 3, `removalCardValue`; Paul, Dec 11: 5,000 a card): the cards a target's effects that come again draw its owner, net of their own discards, and make you discard", () => {
      const triggered = (on: string, effects: object[]) => ({
        kind: "triggered",
        trigger: { on },
        effects,
      });
      // Draw 2 each start phase: 2 cards.
      expect(
        cardEffectsWorth(
          [
            triggered("phaseBegins", [
              { effect: "draw", player: "you", count: 2 },
            ]),
          ],
          5,
        ),
      ).toBe(2);
      // A draw-then-discard of their own (Orga's shape, but coming again): 0.
      expect(
        cardEffectsWorth(
          [
            triggered("phaseBegins", [
              { effect: "draw", player: "you", count: 1 },
              { effect: "discard", player: "you", count: { exact: 1 } },
            ]),
          ],
          5,
        ),
      ).toBe(0);
      // You discard up to 1, and down to 3 from a hand of 5: 1 + 2.
      expect(
        cardEffectsWorth(
          [
            triggered("invading", [
              { effect: "discard", player: "opponent", count: { upTo: 1 } },
            ]),
            triggered("rageChanged", [
              { effect: "discardDownTo", player: "opponent", size: 3 },
            ]),
          ],
          5,
        ),
      ).toBe(3);
      // An [enter] has already happened: it isn't a threat if left.
      expect(
        cardEffectsWorth(
          [triggered("enter", [{ effect: "draw", player: "you", count: 2 }])],
          5,
        ),
      ).toBe(0);
    });

    it("rule 35, guard bonus (#501 gap 2, `removalGuard`; the sheet's \"guards something they need\"): +3,000 for a target that protects its owner's other cards, and +3,000 once when the removal breaks their counter", () => {
      const heatRay = (target: string, low = false) => {
        const { state, p1 } = withGodzilla1995();
        const p2 = state.players[1] as PlayerState;
        // Your monster in zone 3: Heat Ray ESD01-016 hits their zones 2, 3 and 8 (its column).
        p1.monsterPosition = 3;
        // A 5,000-threat monster (Godzilla (1954) EBP01-001), so a 7,000 card makes their counter.
        if (low) p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
        for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
          p1.zones[z] = [];
          p2.zones[z] = [];
        }
        p2.zones[2] = [[add(state, real(target), "P2")]];
        p1.hand = [add(state, real("ESD01-016"), "P1")];
        const legal = getLegalActions(state, "P1");
        const at = (guard: boolean) =>
          removalVerdicts(
            state,
            legal,
            "P1",
            REMOVAL_PRICE,
            false,
            false,
            true,
            guard,
          )[0]?.score;
        return { on: at(true), off: at(false) };
      };
      // Little Godzilla EBP04-048 (4,000): its strategy cards can't be destroyed by you.
      expect(protectsOthers("EBP04-048")).toBe(true);
      expect(protectsOthers("EBP01-075")).toBe(false);
      expect(heatRay("EBP04-048")).toEqual({ off: 4000, on: 7000 });
      // Anguirus (2004) EBP02-016 (7,000) makes their counter against a 5,000 threat: removing it
      // breaks the counter.
      expect(heatRay("EBP02-016", true)).toEqual({ off: 7000, on: 10000 });
      // Against the 50,000 threat their counter isn't made either way: no bonus.
      expect(heatRay("EBP02-016")).toEqual({ off: 7000, on: 7000 });
    });

    it("rule 35, group 1's price (#501 gap 4, `removalPriceGroup1`; measured Dec 13: a spend must remove something): Despair below 2 rage removes nothing and is held; at 2 rage with a target in reach it's spent", () => {
      const despair = (rage: number) => {
        const { state, p1 } = withGodzilla1995();
        const p2 = state.players[1] as PlayerState;
        p1.monsterPosition = 5;
        p1.rage = rage;
        for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
          p1.zones[z] = [];
          p2.zones[z] = [];
        }
        // Kumonga (2004) EBP04-056, 2,000, at or before your monster's zone.
        p2.zones[3] = [[add(state, real("EBP04-056"), "P2")]];
        p1.hand = [add(state, real("EBP02-018"), "P1")];
        const legal = getLegalActions(state, "P1");
        return {
          verdicts: removalVerdicts(
            state,
            legal,
            "P1",
            REMOVAL_PRICE_GROUP1,
            false,
            false,
            true,
          ),
          below: removalBelowPrice(
            state,
            legal,
            "P1",
            REMOVAL_PRICE_GROUP1,
            false,
            false,
            true,
          ).length,
        };
      };
      expect(Object.values(REMOVAL_PRICE_GROUP1)).toEqual([1000, 1000, 1000]);
      // 1 rage: Despair does nothing (it needs 2 or more), so it scores 0 and is held.
      const weak = despair(1);
      if (weak.verdicts.length > 0) expect(weak.verdicts[0]?.score).toBe(0);
      expect(weak.below).toBeGreaterThan(0);
      // 2 rage: it destroys the Kumonga (2,000), over the 1,000 price.
      const strong = despair(2);
      expect(strong.verdicts[0]?.score).toBe(2000);
      expect(strong.below).toBe(0);
    });

    it("rule 35, group 2's price (#501 gap 4, `removalPriceGroup2`; measured Dec 13: 5,000): Godzilla vs. King Ghidorah on one 2,000 target is held; on 2,000 and 3,000 together it's spent", () => {
      const gvkg = (targets: string[]) => {
        const { state, p1 } = withGodzilla1995();
        const p2 = state.players[1] as PlayerState;
        // Zone 5: the rank 4 strategy can be activated (8.3.1).
        p1.monsterPosition = 5;
        for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
          p1.zones[z] = [];
          p2.zones[z] = [];
        }
        targets.forEach((t, i) => {
          p2.zones[(i + 1) as ZoneNumber] = [[add(state, real(t), "P2")]];
        });
        p1.hand = [add(state, real("EBP02-071"), "P1")];
        const legal = getLegalActions(state, "P1");
        return removalBelowPrice(
          state,
          legal,
          "P1",
          REMOVAL_PRICE_GROUP2,
          false,
          false,
          true,
        ).length;
      };
      expect(REMOVAL_PRICE_GROUP2["EBP02-071"]).toBe(5000);
      // Kumonga (2004) EBP04-056 (rank 2, 2,000) alone: under the price.
      expect(gvkg(["EBP04-056"])).toBeGreaterThan(0);
      // With Super-X ESD02-009 (rank 4, 3,000): its first mode destroys both, 5,000.
      expect(gvkg(["EBP04-056", "ESD02-009"])).toBe(0);
    });

    it("rule 35, target ranking (#501 gap 1, `removalRank`): a removal that picks its target scores its best target, not its first option, and at its pick the best target is favored", () => {
      const { state, p1 } = withGodzilla1995();
      const p2 = state.players[1] as PlayerState;
      // Despair EBP02-018 (2 or more rage: destroy 1 of their battle cards at or before your
      // monster's zone), priced here at 5,000 for the test; the Heat Ray family never picks.
      const PRICES = { "EBP02-018": 5000 };
      p1.monsterPosition = 5;
      p1.rage = 2;
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
        p1.zones[z] = [];
        p2.zones[z] = [];
      }
      // Kumonga (2004) EBP04-056, 2,000, and Anguirus (2004) EBP02-016, 7,000.
      p2.zones[1] = [[add(state, real("EBP04-056"), "P2")]];
      const anguirus = add(state, real("EBP02-016"), "P2");
      p2.zones[3] = [[anguirus]];
      p1.hand = [add(state, real("EBP02-018"), "P1")];
      const legal = getLegalActions(state, "P1");
      const ranked = removalVerdicts(
        state,
        legal,
        "P1",
        PRICES,
        false,
        false,
        true,
      );
      const first = removalVerdicts(
        state,
        legal,
        "P1",
        PRICES,
        false,
        false,
        false,
      );
      expect(ranked.length).toBeGreaterThan(0);
      for (const v of ranked) expect(v.score).toBe(7000);
      expect(
        removalBelowPrice(state, legal, "P1", PRICES, false, false, true),
      ).toEqual([]);
      // Off: the first option's score (the Kumonga, 2,000), below the price.
      expect(first.map((v) => v.score)).toContain(2000);
      expect(
        removalBelowPrice(state, legal, "P1", PRICES, false, false, false)
          .length,
      ).toBeGreaterThan(0);
      // At Despair's pick, the Anguirus is the favored target.
      const activate = ranked[0]!.action;
      const pick = advanceToDecision(applyAction(state, activate));
      expect(pick.pendingChoice?.player).toBe("P1");
      const options = getLegalActions(pick, "P1");
      const best = removalBestPicks(pick, options, "P1", PRICES);
      expect(best.length).toBeGreaterThan(0);
      for (const a of best)
        expect(
          a.type === "choose" &&
            pick.pendingChoice?.options.find((o) => o.id === a.optionId)
              ?.cardId,
        ).toBe(anguirus.cardId);
      // Not at a pick that isn't a priced removal's.
      expect(removalBestPicks(pick, options, "P1", {})).toEqual([]);
    });

    it("rule 35, threat if left (#501, Paul, Nov 20; the sheet's scenario 5): Destoroyah Aggregate Form scores its next form plus the Godzilla vs. Destoroyah copies it turns on, over the 10,000 price; with `removalThreatIfLeft` off it's 3,000, below it", () => {
      const board = (opts: { second?: boolean; vs?: number } = {}) => {
        const { state, p1 } = withGodzilla1995();
        const p2 = state.players[1] as PlayerState;
        // Your monster in zone 3: Heat Ray ESD01-016 hits their zones 2, 3 and 8 (its column).
        p1.monsterPosition = 3;
        for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
          p1.zones[z] = [];
          p2.zones[z] = [];
        }
        const target = add(state, real("EBP01-049"), "P2");
        p2.zones[2] = [[target]];
        // Another Destoroyah battle card of theirs, outside the column.
        if (opts.second) p2.zones[5] = [[add(state, real("EBP01-049"), "P2")]];
        // Their hidden cards (the guess): Flying Form EBP01-054 (4,000) and the Godzilla vs.
        // Destoroyah EBP01-062 copies.
        p2.hand = [];
        p2.deck = [
          add(state, real("EBP01-054"), "P2"),
          ...Array.from({ length: opts.vs ?? 2 }, () =>
            add(state, real("EBP01-062"), "P2"),
          ),
        ];
        p1.hand = [add(state, real("ESD01-016"), "P1")];
        return { state, target, legal: getLegalActions(state, "P1") };
      };
      const MEASURED = { "ESD01-016": 10000 };
      const { state, target, legal } = board();
      // 4,000 (Flying Form) + 2 x 10,000 (Godzilla vs. Destoroyah). The sheet's 34,000 also
      // counts 2 rage the scenario assumes; Aggregate Form's own effects take none.
      expect(threatIfLeft(state, "P2", target, "P1")).toBe(24000);
      const [on] = removalVerdicts(state, legal, "P1", MEASURED, true);
      expect(on).toMatchObject({ score: 24000, price: 10000, ifLeft: 21000 });
      expect(removalBelowPrice(state, legal, "P1", MEASURED, true)).toEqual([]);
      // Off (the paired check's control): its counter power now, 3,000, below the price.
      const [off] = removalVerdicts(state, legal, "P1", MEASURED, false);
      expect(off?.score).toBe(3000);
      expect(off?.ifLeft).toBeUndefined();
      // (Every Heat Ray activation, one per strategy zone, is below it.)
      expect(
        removalBelowPrice(state, legal, "P1", MEASURED, false).length,
      ).toBeGreaterThan(0);
      // Another Destoroyah battle card of theirs keeps Godzilla vs. Destoroyah on: only the next
      // form counts.
      const two = board({ second: true });
      expect(threatIfLeft(two.state, "P2", two.target, "P1")).toBe(4000);
    });

    it("rule 35, threat if left (#501, a tester's record 62414e4b --at 37): Monster X EBP04-047's printed -1 (a varying value) counts as 0, so its if-left part is its next form, Kaizer Ghidorah's 11,000, not 11,001", () => {
      const { state, p1 } = withGodzilla1995();
      const p2 = state.players[1] as PlayerState;
      p1.monsterPosition = 3;
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
        p1.zones[z] = [];
        p2.zones[z] = [];
      }
      p2.zones[2] = [[add(state, real("EBP04-047"), "P2")]];
      p2.hand = [];
      p2.deck = [add(state, real("EBP04-068"), "P2")];
      p1.hand = [add(state, real("ESD01-016"), "P1")];
      const legal = getLegalActions(state, "P1");
      const [on] = removalVerdicts(
        state,
        legal,
        "P1",
        { "ESD01-016": 10000 },
        true,
      );
      expect(on).toMatchObject({ score: 11000, ifLeft: 11000 });
      const [off] = removalVerdicts(
        state,
        legal,
        "P1",
        { "ESD01-016": 10000 },
        false,
      );
      expect(off?.score).toBe(0);
    });

    it("rule 35, threat if left (#501): the rage a target's effects take from you, 5,000 a rage; a reset to 0 is your rage now; its [enter] doesn't count", () => {
      const worth = (number: string, rage: number) => {
        const { state, p1 } = withGodzilla1995();
        const p2 = state.players[1] as PlayerState;
        p1.rage = rage;
        p2.hand = [];
        p2.deck = [];
        const target = add(state, real(number), "P2");
        p2.zones[1] = [[target]];
        return threatIfLeft(state, "P2", target, "P1");
      };
      // Jet Jaguar (2021) EBP04-064: -3 rage at the beginning of its owner's counter phase.
      expect(worth("EBP04-064", 0)).toBe(15000);
      // Godzilla Against Mechagodzilla EBP01-073: sets your rage to 0 when their monster invades.
      expect(worth("EBP01-073", 3)).toBe(15000);
      expect(worth("EBP01-073", 0)).toBe(0);
      // A [enter] rage cut is spent once it's on the board (ESD01-011).
      expect(worth("ESD01-011", 3)).toBe(0);
    });

    it("rule 25 (#337, a tester's record 4b49a66b, move 57): with your monster in zone 6, a battle card isn't played into zone 5, where a counter moves it back and crushes it (5.15.1.1), while zone 1 is open", () => {
      const { state, p1 } = withGodzilla1995();
      // Your monster in zone 6 (behind it is zone 5; its path is 7 and 8). Rank 1 Monster X.
      p1.monsterPosition = 6;
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
      const card = add(state, { ...real("EBP04-047"), rank: 1 }, "P1");
      p1.hand = [card];
      const legal = getLegalActions(state, "P1");
      const play = (zone: number) =>
        legal.find(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === card.instanceId &&
            a.zone === zone,
        );
      expect(play(5)).toBeDefined();
      expect(play(1)).toBeDefined();
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(play(5)!)).toBe(true);
      expect(dead.has(play(1)!)).toBe(false);
      // `ownBehind: false` (the paired check's control): zone 5 is the search's call again.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        ownBehind: false,
      });
      expect(off.has(play(5)!)).toBe(false);
      // With your monster in zone 4 there's no zone behind it: the rule is silent.
      p1.monsterPosition = 4;
      const legal4 = getLegalActions(state, "P1");
      const at4 = cardRulesDead(state, legal4, "P1", undefined, {
        ownPath: false,
      });
      for (const a of legal4)
        if (a.type === "playBattle") expect(at4.has(a)).toBe(false);
    });

    it("rule 26 (#328, a tester's record 815bc729, move 83): with Thousand-Year Dragon King Ghidorah EBP03-029's [invading] modes active (7 cards under it) and an invasion legal, Mecha-King Ghidorah EBP02-051 isn't stacked on it; a second EBP03-029 may be", () => {
      const { state, p1 } = withGodzilla1995();
      // Your monster: EBP03-029 on top of 7 King Ghidorah cards (its 7-card condition met).
      p1.monsterPosition = 3;
      p1.invadingMonsterZone = [
        ...Array.from({ length: 7 }, () => add(state, real("EBP02-045"), "P1")),
        add(state, real("EBP03-029"), "P1"),
      ];
      const mecha = add(state, real("EBP02-051"), "P1");
      const copy = add(state, real("EBP03-029"), "P1");
      // An icon-1 battle card to invade with.
      p1.hand = [mecha, copy, add(state, real("EBP01-002"), "P1")];
      const legal = getLegalActions(state, "P1");
      const stack = (id: string) =>
        legal.find((a) => a.type === "playMonster" && a.cardInstanceId === id);
      expect(stack(mecha.instanceId)).toBeDefined();
      expect(stack(copy.instanceId)).toBeDefined();
      expect(legal.some((a) => a.type === "invade")).toBe(true);
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(stack(mecha.instanceId)!)).toBe(true);
      expect(dead.has(stack(copy.instanceId)!)).toBe(false);
      // `activeInvading: false` (the paired check's control): the stack is the search's call.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        activeInvading: false,
      });
      expect(off.has(stack(mecha.instanceId)!)).toBe(false);
      // With 6 cards under it the modes aren't active: the rule is silent.
      p1.invadingMonsterZone = p1.invadingMonsterZone.slice(1);
      const legal6 = getLegalActions(state, "P1");
      const dead6 = cardRulesDead(state, legal6, "P1");
      const stack6 = legal6.find(
        (a) =>
          a.type === "playMonster" && a.cardInstanceId === mecha.instanceId,
      );
      expect(stack6 && dead6.has(stack6)).toBe(false);
    });

    it("rule 27 (#353, a tester's record 457786fa, move 84): drawing then discarding (5.7.1), Godzilla vs. Megaguirus EBP01-064 isn't discarded while a rank 8 battle card (out of reach: their monster in zone 3, 8.2.1) can go", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      const strategy = add(state, real("EBP01-064"), "P1");
      const perfect = add(state, real("ESD02-013"), "P1");
      p1.hand = [strategy, perfect];
      const discard = (oppAt: ZoneNumber) => {
        opp.monsterPosition = oppAt;
        state.pendingChoice = {
          id: 950,
          player: "P1",
          kind: "target",
          rule: "5.7.1",
          options: [strategy, perfect].map((c) => ({
            id: c.instanceId,
            cardId: c.cardId,
            abilityId: "EBP01-047#enter-draw",
          })),
        };
        const legal = getLegalActions(state, "P1");
        const pick = (id: string) =>
          legal.find((a) => a.type === "choose" && a.optionId === id);
        return {
          legal,
          strategy: pick(strategy.instanceId)!,
          perfect: pick(perfect.instanceId)!,
        };
      };
      const near = discard(3);
      const dead = cardRulesDead(state, near.legal, "P1");
      expect(dead.has(near.strategy)).toBe(true);
      expect(dead.has(near.perfect)).toBe(false);
      // `keepStrategy: false` (the paired check's control): either may go.
      const off = cardRulesDead(state, near.legal, "P1", undefined, {
        keepStrategy: false,
      });
      expect(off.has(near.strategy)).toBe(false);
      // Their monster in zone 6: rank 8 is in reach by your next turn, so the rule is silent.
      const far = discard(6);
      expect(cardRulesDead(state, far.legal, "P1").has(far.strategy)).toBe(
        false,
      );
    });

    it("rule 28 (#326, a tester's record a3d7cf37, move 6): forced to discard one (5.7.1), the only Rank II King Ghidorah (1964) EBP02-045 stays and the Rank IV Mecha-King Ghidorah EBP02-051 goes", () => {
      const { state, p1 } = withGodzilla1995();
      const r2 = add(state, real("EBP02-045"), "P1");
      const r4 = add(state, real("EBP02-051"), "P1");
      p1.hand = [r2, r4];
      state.pendingChoice = {
        id: 951,
        player: "P1",
        kind: "target",
        rule: "5.7.1",
        options: [r2, r4].map((c) => ({
          id: c.instanceId,
          cardId: c.cardId,
          abilityId: "ESD01-005#discard",
        })),
      };
      const legal = getLegalActions(state, "P1");
      const pick = (id: string) =>
        legal.find((a) => a.type === "choose" && a.optionId === id)!;
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(pick(r2.instanceId))).toBe(true);
      expect(dead.has(pick(r4.instanceId))).toBe(false);
      // `keepLowRank: false` (the paired check's control): either may go.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        keepLowRank: false,
      });
      expect(off.has(pick(r2.instanceId))).toBe(false);
      // Two Rank II copies (a tester's 0f5bcddb move 4): a spare copy may go.
      const spare = add(state, real("EBP02-045"), "P1");
      p1.hand = [r2, spare];
      state.pendingChoice = {
        ...state.pendingChoice,
        options: [r2, spare].map((c) => ({
          id: c.instanceId,
          cardId: c.cardId,
          abilityId: "ESD01-005#discard",
        })),
      };
      const legal2 = getLegalActions(state, "P1");
      const dead2 = cardRulesDead(state, legal2, "P1");
      for (const a of legal2)
        if (a.type === "choose") expect(dead2.has(a)).toBe(false);
    });

    it("rule 21: a [revenge] card (Dorat EBP02-058) is left to rule 17, which wants it on the path", () => {
      const { state, p1 } = withGodzilla1995();
      p1.monsterPosition = 3;
      const dorat = add(state, { ...real("EBP02-058"), rank: 1 }, "P1");
      p1.hand = [dorat];
      const legal = getLegalActions(state, "P1");
      const dead = cardRulesDead(state, legal, "P1");
      const onPath = legal.filter(
        (a) =>
          a.type === "playBattle" &&
          a.cardInstanceId === dorat.instanceId &&
          (a.zone === 4 || a.zone === 5),
      );
      expect(onPath.length).toBeGreaterThan(0);
      for (const a of onPath) expect(dead.has(a)).toBe(false);
    });

    it("#339: a [revenge] card (Dorat EBP02-058) goes in zone 8 only when an invasion this turn takes your own monster there", () => {
      const judge = (pay: string) => {
        const { state, p1 } = withGodzilla1995();
        // Your monster in zone 6; your own Dorat in zone 7: zone 8 is the only zone ahead.
        p1.monsterPosition = 6;
        p1.zones[7] = [[add(state, real("EBP02-058"), "P1")]];
        const dorat = add(state, { ...real("EBP02-058"), rank: 1 }, "P1");
        p1.hand = [dorat, add(state, real(pay), "P1")];
        const legal = getLegalActions(state, "P1");
        const at8 = legal.filter(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === dorat.instanceId &&
            a.zone === 8,
        );
        expect(at8.length).toBeGreaterThan(0);
        const dead = cardRulesDead(state, legal, "P1");
        const off = cardRulesDead(state, legal, "P1", undefined, {
          revengeStep: false,
        });
        return {
          on: at8.map((a) => dead.has(a)),
          off: at8.map((a) => off.has(a)),
        };
      };
      // An icon-1 invasion only reaches zone 7: zone 8 is left out (but not with the switch off).
      const one = judge("EBP01-002");
      for (const d of one.on) expect(d).toBe(true);
      for (const d of one.off) expect(d).toBe(false);
      // An icon-2 invasion (EBP01-073) takes your monster to zone 8: the Dorat may go there.
      for (const d of judge("EBP01-073").on) expect(d).toBe(false);
    });

    it("rule 17, `revengeGreenBlock` (Dec 25, on by default Dec 27): against a green monster in zone 5+, Cretaceous King Ghidorah (1998) EBP03-059 [revenge] may block an empty zone 8 (5.13.1.1.1); off, or against a non-green monster, rule 17 keeps it out (11.3)", () => {
      const judge = (theirMonster: string, theirZone: number) => {
        const { state, p1 } = withGodzilla1995();
        const p2 = state.players.find((p) => p.id === "P2")!;
        p2.invadingMonsterZone.push(add(state, real(theirMonster), "P2"));
        p2.monsterPosition = theirZone as never;
        const cretaceous = add(state, { ...real("EBP03-059"), rank: 1 }, "P1");
        p1.hand = [cretaceous];
        const legal = getLegalActions(state, "P1");
        const at8 = legal.filter(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === cretaceous.instanceId &&
            a.zone === 8 &&
            !a.onTop,
        );
        const on = cardRulesDead(state, legal, "P1");
        const off = cardRulesDead(state, legal, "P1", undefined, {
          revengeGreenBlock: false,
        });
        return {
          legal: at8.length,
          on: at8.map((a) => on.has(a)),
          off: at8.map((a) => off.has(a)),
        };
      };
      // Gigan (1972) EBP02-041 is green; their monster in zone 6.
      const green = judge("EBP02-041", 6);
      expect(green.legal).toBeGreaterThan(0);
      for (const d of green.on) expect(d).toBe(false);
      for (const d of green.off) expect(d).toBe(true);
      // Their monster only in zone 4: rule 17 as before.
      for (const d of judge("EBP02-041", 4).on) expect(d).toBe(true);
      // A non-green monster (Godzilla (2023) ESD01-004): rule 17 as before.
      for (const d of judge("ESD01-004", 6).on) expect(d).toBe(true);
    });

    it("rule 24 (#325): paying for an invasion, the Orange (King Ghidorah (1998) EBP03-063, which comes back from the discard pile) goes, not Mecha-King Ghidorah EBP02-068", () => {
      const { state, p1 } = withGodzilla1995();
      const orange = add(state, real("EBP03-063"), "P1");
      const mechaKing = add(state, real("EBP02-068"), "P1");
      p1.hand = [orange, mechaKing];
      const legal = getLegalActions(state, "P1");
      const pay = (id: string) =>
        legal.find((a) => a.type === "invade" && a.cardInstanceId === id);
      expect(pay(orange.instanceId)).toBeDefined();
      expect(pay(mechaKing.instanceId)).toBeDefined();
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(pay(mechaKing.instanceId)!)).toBe(true);
      expect(dead.has(pay(orange.instanceId)!)).toBe(false);
      // `recurDiscard: false` (the paired check's control): rule 24 is off.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        recurDiscard: false,
        ownPath: false,
      });
      expect(off.has(pay(mechaKing.instanceId)!)).toBe(false);
    });

    it("rule 22b (#378, the owner's record 1dfdd328 move 88): The Slithering Disaster EBP04-078 isn't activated while it can move nothing (their monster outside zones 3-5); in zone 4 it is; a spare copy may go as hand cycling", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      const sd = () => add(state, { ...real("EBP04-078"), rank: 1 }, "P1");
      const idle = (oppAt: ZoneNumber, copies: number) => {
        opp.monsterPosition = oppAt;
        p1.hand = Array.from({ length: copies }, sd);
        p1.rage = 10;
        const legal = getLegalActions(state, "P1");
        const plays = legal.filter(
          (a) =>
            a.type === "activateStrategy" &&
            a.cardInstanceId === p1.hand[0]!.instanceId,
        );
        expect(plays.length).toBeGreaterThan(0);
        return {
          on: plays.map((a) => cardRulesDead(state, legal, "P1").has(a)),
          off: plays.map((a) =>
            cardRulesDead(state, legal, "P1", undefined, {
              targetAll: false,
            }).has(a),
          ),
        };
      };
      const far = idle(7, 1);
      for (const d of far.on) expect(d).toBe(true);
      // `targetAll: false` (the paired check's control): no 22b.
      for (const d of far.off) expect(d).toBe(false);
      // Their monster in zone 4: it moves it, so 22b says nothing (other rules may still judge it).
      const near = idle(4, 1);
      expect(near.on).toEqual(near.off);
      // Two copies in hand: the exception, a spare may go as the turn's hand cycling.
      for (const d of idle(7, 2).on) expect(d).toBe(false);
    });

    it("rules 22 and 22b narrowed (`targetFuel`, Paul, Dec 10; a tester's record 4176c030 move 95): Space Beam EBP01-031 with no Mechagodzilla in zone 8 changes nothing itself, but Multi-purpose Fighting System-3 EBP04-043 on your board places a strategy card with [invade-2] from your strategy zones under itself (its counter power), so it isn't ruled out; an [invade-1] strategy still is", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      opp.monsterPosition = 7;
      p1.rage = 10;
      // Space Beam's own effect, their discard down to 2 (5.7.2), has nothing to do with 2 cards
      // in their hand; with more it does (see the `idleAsksOpponent` test).
      opp.hand = opp.hand.slice(0, 2);
      const verdict = (card: string, board: boolean, fuel: boolean) => {
        for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
        if (board) p1.zones[1] = [[add(state, real("EBP04-043"), "P1")]];
        const strategy = add(state, { ...real(card), rank: 1 }, "P1");
        p1.hand = [strategy];
        const legal = getLegalActions(state, "P1");
        const plays = legal.filter(
          (a) =>
            a.type === "activateStrategy" &&
            a.cardInstanceId === strategy.instanceId,
        );
        expect(plays.length).toBeGreaterThan(0);
        return plays.every((a) =>
          cardRulesDead(state, legal, "P1", undefined, {
            targetFuel: fuel,
          }).has(a),
        );
      };
      // Without EBP04-043, 22b rules Space Beam out (nothing for it to destroy).
      expect(verdict("EBP01-031", false, true)).toBe(true);
      // With it: kept for the zone (`targetFuel` on), ruled out as before with the switch off.
      expect(verdict("EBP01-031", true, true)).toBe(false);
      expect(verdict("EBP01-031", true, false)).toBe(true);
      // The Slithering Disaster EBP04-078 has [invade-1]: EBP04-043 can't use it, so 22b stands.
      expect(verdict("EBP04-078", true, true)).toBe(true);
    });

    it("rule 22b: a strategy with a continuous ability (Entangling Fear EBP04-081, whose effect is staying in play) isn't judged", () => {
      const { state, p1 } = withGodzilla1995();
      const fear = add(state, { ...real("EBP04-081"), rank: 1 }, "P1");
      p1.hand = [fear];
      const legal = getLegalActions(state, "P1");
      const plays = legal.filter(
        (a) =>
          a.type === "activateStrategy" && a.cardInstanceId === fear.instanceId,
      );
      expect(plays.length).toBeGreaterThan(0);
      const off = cardRulesDead(state, legal, "P1", undefined, {
        targetAll: false,
      });
      const on = cardRulesDead(state, legal, "P1");
      for (const a of plays) expect(on.has(a)).toBe(off.has(a));
    });

    it("rule 22b with `lastingTriggers` (Set 5 play check, Dec 18): Crystal Prison EBP05-058 changes nothing when placed, but its end-phase and leaving triggers fire later, so it isn't ruled out; with the switch off it is, as before", () => {
      const { state, p1 } = withGodzilla1995();
      // No battle card of rank 4 or lower in P1's zones: nothing for the Prison to take yet.
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
      const prison = add(state, { ...real("EBP05-058"), rank: 1 }, "P1");
      p1.hand = [prison];
      const legal = getLegalActions(state, "P1");
      const plays = legal.filter(
        (a) =>
          a.type === "activateStrategy" &&
          a.cardInstanceId === prison.instanceId,
      );
      expect(plays.length).toBeGreaterThan(0);
      const on = cardRulesDead(state, legal, "P1");
      const off = cardRulesDead(state, legal, "P1", undefined, {
        lastingTriggers: false,
      });
      for (const a of plays) {
        expect(on.has(a)).toBe(false);
        expect(off.has(a)).toBe(true);
      }
    });

    it("rule 22b with `idleAsksOpponent` (card-stats check, Dec 20): Humanity's Crime and Punishment ESD03-008 has the opponent pick the battle card they keep before it destroys the rest (5.7), so its effect waits on their choice; it isn't ruled out; with the switch off it is, as before", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
        p1.zones[z] = [];
        opp.zones[z] = [];
      }
      // Your monster rank III or higher (Godzilla (1995)); two battle cards of yours, three of theirs.
      p1.zones[1] = [[add(state, { ...real("EBP01-075"), rank: 1 }, "P1")]];
      p1.zones[2] = [[add(state, { ...real("EBP01-075"), rank: 1 }, "P1")]];
      opp.zones[3] = [[add(state, { ...real("EBP01-075"), rank: 1 }, "P2")]];
      opp.zones[4] = [[add(state, { ...real("EBP01-075"), rank: 1 }, "P2")]];
      opp.zones[5] = [[add(state, { ...real("EBP01-075"), rank: 1 }, "P2")]];
      p1.rage = 0;
      const crime = add(state, { ...real("ESD03-008"), rank: 1 }, "P1");
      p1.hand = [crime];
      const legal = getLegalActions(state, "P1");
      const plays = legal.filter(
        (a) =>
          a.type === "activateStrategy" &&
          a.cardInstanceId === crime.instanceId,
      );
      expect(plays.length).toBeGreaterThan(0);
      const on = cardRulesDead(state, legal, "P1");
      const off = cardRulesDead(state, legal, "P1", undefined, {
        idleAsksOpponent: false,
      });
      for (const a of plays) {
        expect(on.has(a)).toBe(false);
        expect(off.has(a)).toBe(true);
      }
      // Space Beam EBP01-031 (2+ rage: they discard down to 2, choosing which, 5.7.2): with 3 or
      // more cards in their hand it changes their discard pile, so it isn't idle; with 2 it is.
      const beam = (theirs: number) => {
        opp.hand = Array.from({ length: theirs }, () =>
          add(state, real("EBP01-075"), "P2"),
        );
        p1.rage = 10;
        const card = add(state, { ...real("EBP01-031"), rank: 1 }, "P1");
        p1.hand = [card];
        const all = getLegalActions(state, "P1");
        const acts = all.filter(
          (a) =>
            a.type === "activateStrategy" &&
            a.cardInstanceId === card.instanceId,
        );
        expect(acts.length).toBeGreaterThan(0);
        return {
          on: acts.every((a) => cardRulesDead(state, all, "P1").has(a)),
          off: acts.every((a) =>
            cardRulesDead(state, all, "P1", undefined, {
              idleAsksOpponent: false,
            }).has(a),
          ),
        };
      };
      expect(beam(4)).toEqual({ on: false, off: true });
      expect(beam(2)).toEqual({ on: true, off: true });
    });

    it("rule 23 (#345): a King isn't played over your own Kings in zones 1 and 2 while zones 3 and 4 are open", () => {
      const { state, p1 } = withGodzilla1995();
      // Your monster in zone 6 (its path is 7 and 8). Rank 1 Kings, playable anywhere (8.2.1).
      p1.zones[1] = [[add(state, { ...real("EBP01-075"), rank: 1 }, "P1")]];
      p1.zones[2] = [[add(state, { ...real("EBP01-075"), rank: 1 }, "P1")]];
      for (const z of [3, 4, 5, 7, 8] as const) p1.zones[z] = [];
      const king = add(state, { ...real("EBP01-075"), rank: 1 }, "P1");
      p1.hand = [king];
      const legal = getLegalActions(state, "P1");
      const play = (zone: number) =>
        legal.find(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === king.instanceId &&
            a.zone === zone,
        );
      expect(play(1)).toBeDefined();
      expect(play(3)).toBeDefined();
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(play(1)!)).toBe(true);
      expect(dead.has(play(2)!)).toBe(true);
      expect(dead.has(play(3)!)).toBe(false);
      // `ownCover: false` (the paired check's control): covering is the search's call again.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        ownCover: false,
      });
      expect(off.has(play(1)!)).toBe(false);
    });

    it("rule 22 (#336): Godzilla vs. Megaguirus EBP01-064 isn't activated when it can destroy nothing (no legal target); with a rank 4 or lower battle card of theirs, it is", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      opp.monsterPosition = 6;
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) opp.zones[z] = [];
      const gvm = add(state, real("EBP01-064"), "P1");
      p1.hand = [gvm];
      const judge = () => {
        const legal = getLegalActions(state, "P1");
        const dead = cardRulesDead(state, legal, "P1");
        const activations = legal.filter(
          (a) =>
            a.type === "activateStrategy" &&
            a.cardInstanceId === gvm.instanceId,
        );
        expect(activations.length).toBeGreaterThan(0);
        return activations.map((a) => dead.has(a));
      };
      for (const d of judge()) expect(d).toBe(true);
      // `targetCheck: false` (the paired check's control): rule 22 is off.
      const legal = getLegalActions(state, "P1");
      // Rule 22b (`targetAll`, #378) catches it too, so both are off for the old behavior.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        targetCheck: false,
        targetAll: false,
      });
      for (const a of legal)
        if (
          a.type === "activateStrategy" &&
          a.cardInstanceId === gvm.instanceId
        )
          expect(off.has(a)).toBe(false);
      // A rank 4 battle card of theirs: the first mode destroys it.
      opp.zones[3] = [[add(state, { ...real("ESD02-012"), rank: 4 }, "P2")]];
      for (const d of judge()) expect(d).toBe(false);
    });

    it("rule 30 (#386, the owner's record b0724213 move 67): Godzilla vs. Megaguirus EBP01-064 with 4+ of your battle cards takes the zone wipe over one destroy, then the zone that destroys the most", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      opp.monsterPosition = 6;
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) opp.zones[z] = [];
      // Their rank 4 battle cards in zones 1, 2, 3 and 7: zone 2's wipe takes three.
      for (const z of [1, 2, 3, 7] as const)
        opp.zones[z] = [[add(state, { ...real("ESD02-012"), rank: 4 }, "P2")]];
      // Four of your own battle cards: the wipe mode is offered (E7).
      for (const z of [1, 2, 3, 4] as const)
        p1.zones[z] = [[add(state, { ...real("ESD02-012"), rank: 1 }, "P1")]];
      const gvm = add(state, real("EBP01-064"), "P1");
      p1.hand = [gvm];
      const activate = getLegalActions(state, "P1").find(
        (a) =>
          a.type === "activateStrategy" && a.cardInstanceId === gvm.instanceId,
      );
      if (!activate) throw new Error("no activation");
      let s = advanceToDecision(applyAction(state, activate));
      const modes = getLegalActions(s, "P1").filter((a) => a.type === "choose");
      expect(s.pendingChoice?.kind).toBe("option");
      expect(modes.map((a) => a.type === "choose" && a.optionId)).toEqual([
        "0",
        "1",
      ]);
      const dead = cardRulesDead(s, modes, "P1");
      expect(modes.map((a) => dead.has(a))).toEqual([true, false]);
      // `modeBest: false` (the paired check's control): no rule 30.
      const off = cardRulesDead(s, modes, "P1", undefined, { modeBest: false });
      expect(modes.map((a) => off.has(a))).toEqual([false, false]);
      // The wipe: zone 2 (zones 1-3) destroys the most; every other zone fewer.
      s = advanceToDecision(applyAction(s, modes[1] as Action));
      const zones = getLegalActions(s, "P1").filter((a) => a.type === "choose");
      const zoneDead = cardRulesDead(s, zones, "P1");
      const kept = zones.filter((a) => !zoneDead.has(a));
      expect(kept.map((a) => a.type === "choose" && a.optionId)).toEqual([
        "P2:2",
      ]);
    });

    it("rule 23 (#345, a tester's record 68a648ca, move 14): Biollante Rose Form EBP01-048 isn't played over its own Rose Form in zone 6 while zone 7 is open off the path", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      // The record's board: your monster in zone 3 (its path is 4 and 5), zones 4, 5 and 7 empty.
      p1.monsterPosition = 3;
      opp.monsterPosition = 3;
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
      const rank1 = (n: string) => add(state, { ...real(n), rank: 1 }, "P1");
      p1.zones[1] = [[rank1("EBP01-047")]];
      p1.zones[2] = [[rank1("ESD02-008")]];
      p1.zones[6] = [[rank1("EBP01-048")]];
      p1.zones[8] = [[rank1("EBP01-047")]];
      const rose = rank1("EBP01-048");
      p1.hand = [rose];
      const legal = getLegalActions(state, "P1");
      const play = (zone: number) =>
        legal.find(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === rose.instanceId &&
            a.zone === zone &&
            !a.onTop,
        );
      expect(play(6)).toBeDefined();
      expect(play(7)).toBeDefined();
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(play(6)!)).toBe(true);
      expect(dead.has(play(7)!)).toBe(false);
    });

    it("rule 23 (#405): Godzilla Jr. EBP03-051's play on top of your Little Godzilla (3.2.5, its card text) is kept; its plain play there, which destroys the Little Godzilla (11.5), is removed", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      // Your monster in zone 3 (its path is 4 and 5); theirs in zone 7, so rank 7 can be played.
      p1.monsterPosition = 3;
      opp.monsterPosition = 7;
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
      p1.zones[6] = [[add(state, real("EBP02-033"), "P1")]];
      const junior = add(state, real("EBP03-051"), "P1");
      p1.hand = [junior];
      const legal = getLegalActions(state, "P1");
      const play = (zone: number, onTop: boolean) =>
        legal.find(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === junior.instanceId &&
            a.zone === zone &&
            !!a.onTop === onTop,
        );
      expect(play(6, true)).toBeDefined();
      expect(play(6, false)).toBeDefined();
      expect(play(7, false)).toBeDefined();
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(play(6, true)!)).toBe(false);
      expect(dead.has(play(6, false)!)).toBe(true);
    });

    it("rule 23b (#345, a tester's record 68a648ca, move 48): with no empty zone, Destoroyah Aggregate Form EBP01-049 goes over a Tentacles token, not over its own Aggregate in zone 8", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      // The record's board: your monster in zone 4, every other zone full, Tentacles in 5 and 7.
      p1.monsterPosition = 4;
      opp.monsterPosition = 4;
      const rank1 = (n: string) => add(state, { ...real(n), rank: 1 }, "P1");
      const tentacles = () => add(state, getTokenCard("Tentacles"), "P1");
      p1.zones[1] = [[rank1("EBP01-049")]];
      p1.zones[2] = [[rank1("EBP01-055")]];
      p1.zones[3] = [[rank1("EBP01-058")]];
      p1.zones[4] = [];
      p1.zones[5] = [[tentacles()]];
      p1.zones[6] = [[rank1("EBP02-035")]];
      p1.zones[7] = [[tentacles()]];
      p1.zones[8] = [[rank1("EBP01-049")]];
      const aggregate = rank1("EBP01-049");
      p1.hand = [aggregate];
      const legal = getLegalActions(state, "P1");
      const play = (zone: number) =>
        legal.find(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === aggregate.instanceId &&
            a.zone === zone &&
            !a.onTop,
        );
      expect(play(7)).toBeDefined();
      expect(play(8)).toBeDefined();
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(play(7)!)).toBe(false);
      expect(dead.has(play(8)!)).toBe(true);
      // `coverToken: false`: rule 23 alone is silent with no empty zone.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        coverToken: false,
      });
      expect(off.has(play(8)!)).toBe(false);
    });

    it("rule 23b (#345): with no empty zone off your path, a battle card goes over your own token (Tentacles, 9.1.2.2), not over your own battle card", () => {
      const { state, p1 } = withGodzilla1995();
      // Your monster in zone 6 (its path is 7 and 8); zones 1-5 full, your Tentacles token in 1.
      p1.zones[1] = [[add(state, getTokenCard("Tentacles"), "P1")]];
      for (const z of [2, 3, 4, 5] as const)
        p1.zones[z] = [[add(state, { ...real("EBP01-075"), rank: 1 }, "P1")]];
      for (const z of [7, 8] as const) p1.zones[z] = [];
      const king = add(state, { ...real("EBP01-075"), rank: 1 }, "P1");
      p1.hand = [king];
      const legal = getLegalActions(state, "P1");
      const play = (zone: number) =>
        legal.find(
          (a) =>
            a.type === "playBattle" &&
            a.cardInstanceId === king.instanceId &&
            a.zone === zone,
        );
      expect(play(1)).toBeDefined();
      expect(play(2)).toBeDefined();
      const dead = cardRulesDead(state, legal, "P1");
      expect(dead.has(play(1)!)).toBe(false);
      for (const z of [2, 3, 4, 5]) expect(dead.has(play(z)!)).toBe(true);
      // `coverToken: false` (the paired check's control): rule 23 alone says nothing here.
      const off = cardRulesDead(state, legal, "P1", undefined, {
        coverToken: false,
      });
      for (const z of [2, 3, 4, 5]) expect(off.has(play(z)!)).toBe(false);
    });

    it("rule 2 (Nov 12): from zone 7, Godzilla vs. King Ghidorah EBP02-071 (awakening 6: destroy rank 6 or lower) clears the zone 8 blocker before the winning invasion", () => {
      const { state, p1 } = withGodzilla1995();
      const opp = state.players[1] as PlayerState;
      p1.monsterPosition = 7;
      p1.hand = [
        add(state, real("EBP02-071"), "P1"),
        // Icon 2: from zone 7 the invasion goes 7 to 8, then wins (5.13.1.1.2).
        add(state, real("EBP01-073"), "P1"),
      ];
      opp.zones[8] = [[add(state, { ...real("ESD02-011"), rank: 4 }, "P2")]];
      const legal = getLegalActions(state, "P1");
      const dead = cardRulesDead(state, legal, "P1");
      expect(legal.some((a) => a.type === "invade")).toBe(true);
      for (const a of legal)
        if (a.type === "invade") expect(dead.has(a)).toBe(true);
      expect(
        legal.some((a) => a.type === "activateStrategy" && !dead.has(a)),
      ).toBe(true);
    });

    it("rule 12 (#130, 12.6.2): an Evolution's pick no stronger than the evolving card (Battra (Larva) onto Battra (Larva)) is left out; Battra (Imago) and done stay", () => {
      const { state } = withGodzilla1995();
      const larva = real("ESD02-008");
      const imago = real("ESD02-011");
      state.cards = { ...state.cards, [larva.id]: larva, [imago.id]: imago };
      // The Evolution of a Battra (Larva) in play, at its pick (as the engine asks it).
      state.resolution = {
        standby: {
          standbyId: "s1",
          abilityId: "ESD02-008#evolution",
          sourceInstanceId: "c-larva",
          sourceCardId: larva.id,
          master: "P1",
          timestamp: 0,
          event: { seq: 0, type: "phase", player: "P1", payload: {} },
        },
        stage: "main",
        path: [0],
        bindings: {},
        chosen: [],
        zonePicks: [],
        answer: null,
        replacementPicks: [],
        subject: null,
      };
      state.pendingChoice = {
        id: 99,
        player: "P1",
        kind: "target",
        rule: "12.6.2",
        options: [
          {
            id: "c-other-larva",
            cardId: larva.id,
            abilityId: "ESD02-008#evolution",
          },
          { id: "c-imago", cardId: imago.id, abilityId: "ESD02-008#evolution" },
          { id: "done", cardId: null, abilityId: "ESD02-008#evolution" },
        ],
      };
      const pick = (optionId: string) => ({
        type: "choose" as const,
        player: "P1" as const,
        choiceId: 99,
        optionId,
      });
      const actions = [pick("c-other-larva"), pick("c-imago"), pick("done")];
      // Rule 12 alone (card rule 38, `takeAfterYes`, off).
      const dead = cardRulesDead(state, actions, "P1", undefined, {
        takeAfterYes: false,
      });
      expect([...dead]).toEqual([actions[0]]);
      // With card rule 38 (#566): after the Yes, Battra (Imago) is taken, so done goes too.
      const on = { takeAfterYes: true };
      expect([...cardRulesDead(state, actions, "P1", undefined, on)]).toEqual([
        actions[0],
        actions[2],
      ]);
      // Only the weak pick and done: rule 38 doesn't count the weak pick, so done stays.
      const weakOnly = [actions[0], actions[2]] as typeof actions;
      expect([...cardRulesDead(state, weakOnly, "P1", undefined, on)]).toEqual([
        actions[0],
      ]);
    });

    it("rule 13 (#131): Super-X ESD02-009 ([enter] needs Awakening 4) waits while an invasion can take the monster from zone 3 to 4; in zone 4 it's played", () => {
      expect(enterAwakening("ESD02-009")).toBe(4);
      expect(enterAwakening("ESD01-016")).toBeNull();
      const early = (at: ZoneNumber) => {
        const { state, p1 } = withGodzilla1995();
        p1.monsterPosition = at;
        // Their monster far back: no zone 8 threat (rule 7 stays out).
        (state.players[1] as PlayerState).monsterPosition = 3;
        p1.hand = [
          add(state, { ...real("ESD02-009"), rank: 1 }, "P1"),
          add(state, real("ESD01-016"), "P1"),
        ];
        const legal = getLegalActions(state, "P1");
        const dead = cardRulesDead(state, legal, "P1");
        const plays = legal.filter((a) => a.type === "playBattle");
        expect(plays.length).toBeGreaterThan(0);
        return plays.every((a) => dead.has(a));
      };
      expect(early(3)).toBe(true);
      expect(early(4)).toBe(false);
    });

    it("rule 14 (#263): on turns 1-2 a rage discard that isn't needed is left out, and passing is freed; from turn 3 nothing changes", () => {
      const at = (turn: number) => {
        const { state, p1 } = withGodzilla1995();
        state.turn = turn;
        (state.players[1] as PlayerState).monsterPosition = 2;
        p1.hand = [add(state, real("EBP01-008"), "P1")];
        const legal = getLegalActions(state, "P1");
        const rage = legal.filter((a) => a.type === "gainRage");
        expect(rage.length).toBeGreaterThan(0);
        return {
          dead: rage.every((a) => cardRulesDead(state, legal, "P1").has(a)),
          passFreed: [...rescuedPlays(state, legal, "P1")].some(
            (a) => a.type === "pass",
          ),
        };
      };
      expect(at(1)).toEqual({ dead: true, passFreed: true });
      expect(at(2)).toEqual({ dead: true, passFreed: true });
      expect(at(3)).toEqual({ dead: false, passFreed: false });
    });

    it("rule 14, #534 (`noPlanEarlyRage`): for a deck with no plan (the search sets the flag), a rage discard on turn 2 isn't left out; without the flag, the hold stands", () => {
      const { state, p1 } = withGodzilla1995();
      state.turn = 2;
      (state.players[1] as PlayerState).monsterPosition = 2;
      p1.hand = [add(state, real("EBP01-008"), "P1")];
      const legal = getLegalActions(state, "P1");
      const rage = legal.filter((a) => a.type === "gainRage");
      expect(rage.length).toBeGreaterThan(0);
      const noPlan = cardRulesDead(state, legal, "P1", undefined, {
        noPlanEarlyRage: true,
      });
      for (const a of rage) expect(noPlan.has(a)).toBe(false);
      const planned = cardRulesDead(state, legal, "P1", undefined, {
        noPlanEarlyRage: false,
      });
      for (const a of rage) expect(planned.has(a)).toBe(true);
    });

    it("rule 15 (#264): Godzilla (1954) EBP01-004 (on reaching zone 8, destroy all) isn't stacked while the monster can't reach zone 8 this turn; from zone 6 it can (invasion to 7, end-phase advance to 8)", () => {
      expect(reachZone("EBP01-004")).toBe(8);
      expect(reachZone("ESD01-004")).toBeNull();
      const held = (at: ZoneNumber) => {
        const { state, p1 } = withGodzilla1995();
        p1.monsterPosition = at;
        (state.players[1] as PlayerState).monsterPosition = 2;
        p1.hand = [
          add(state, real("EBP01-004"), "P1"),
          add(state, real("ESD01-016"), "P1"),
        ];
        const legal = getLegalActions(state, "P1");
        const stack = legal.find((a) => a.type === "playMonster");
        if (!stack) throw new Error("Godzilla (1954) can't be stacked here");
        return cardRulesDead(state, legal, "P1").has(stack);
      };
      expect(held(3)).toBe(true);
      expect(held(6)).toBe(false);
    });

    it("rule 16 (#290, 10.5.2.2.1): King Ghidorah (1991) EBP02-049's destroy mode, with no rank 5 or lower battle card to hit, isn't picked while the hand discard does something", () => {
      const { state, p1 } = withGodzilla1995();
      const opponent = state.players[1] as PlayerState;
      opponent.monsterPosition = 2;
      // P1's monster: King Ghidorah ranks 1-3; a second rank 3 from hand goes on top, 3 under it.
      p1.invadingMonsterZone = [
        add(state, real("EBP02-047"), "P1"),
        add(state, real("EBP02-048"), "P1"),
        add(state, real("EBP02-049"), "P1"),
      ];
      p1.hand = [add(state, real("EBP02-049"), "P1")];
      // The opponent: 6 cards in hand, and only a rank 7 battle card in their zones.
      opponent.hand = Array.from({ length: 6 }, () =>
        add(state, real("ESD01-016"), "P2"),
      );
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) opponent.zones[z] = [];
      opponent.zones[1] = [[add(state, real("EBP01-073"), "P2")]];
      const play = getLegalActions(state, "P1").find(
        (a) => a.type === "playMonster",
      );
      if (!play) throw new Error("King Ghidorah (1991) can't be stacked here");
      let s = advanceToDecision(applyAction(state, play));
      for (
        let i = 0;
        i < 4 && s.pendingChoice && s.pendingChoice.kind !== "option";
        i++
      ) {
        const c = s.pendingChoice;
        s = advanceToDecision(
          applyAction(s, {
            type: "choose",
            player: c.player,
            choiceId: c.id,
            optionId: c.options[0]!.id,
          }),
        );
      }
      expect(s.pendingChoice?.kind).toBe("option");
      const legal = getLegalActions(s, "P1");
      const mode = (i: number) =>
        legal.find((a) => a.type === "choose" && a.optionId === String(i))!;
      const dead = cardRulesDead(s, legal, "P1");
      expect(dead.has(mode(0))).toBe(true);
      expect(dead.has(mode(1))).toBe(false);
    });

    it("#289: Mecha-King Ghidorah EBP02-068 in the opponent's monster column blocks their invasion, so rule 7 takes it over zone 8; it isn't stacked on your own Mecha-King there while zone 1 or 2 is empty", () => {
      const setup = () => {
        const { state, p1 } = withGodzilla1995();
        const opponent = state.players[1] as PlayerState;
        opponent.monsterPosition = 6;
        // P1's monster in zone 4, so zones 1 and 2 are open to play in.
        p1.monsterPosition = 4;
        // 9 King Ghidorah cards in the discard pile: Mecha-King at rank 23 - 18 = 5.
        p1.discard = Array.from({ length: 9 }, () =>
          add(state, real("EBP02-047"), "P1"),
        );
        p1.hand = [add(state, real("EBP02-068"), "P1")];
        for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
        return { state, p1 };
      };
      const { state } = setup();
      const legal = getLegalActions(state, "P1");
      const plays = legal.filter(
        (a): a is Extract<typeof a, { type: "playBattle" }> =>
          a.type === "playBattle",
      );
      expect(plays.length).toBeGreaterThan(0);
      const column = plays.filter((a) => {
        const after = advanceToDecision(applyAction(state, a));
        const top = after.players[1]!.invadingMonsterZone.at(-1)!;
        return hasFlag(after, top, "cannotInvade");
      });
      expect(column.length).toBeGreaterThan(0);
      const dead = cardRulesDead(state, legal, "P1");
      for (const a of column) expect(dead.has(a)).toBe(false);
      for (const a of plays) if (a.zone === 8) expect(dead.has(a)).toBe(true);

      // Stacking: your own Mecha-King already in that column, zone 2 empty.
      const zone = column[0]!.zone;
      const second = setup();
      second.p1.zones[zone] = [[add(second.state, real("EBP02-068"), "P1")]];
      const legal2 = getLegalActions(second.state, "P1");
      const dead2 = cardRulesDead(second.state, legal2, "P1");
      for (const a of legal2)
        if (a.type === "playBattle" && a.zone === zone)
          expect(dead2.has(a)).toBe(true);
      expect(
        legal2.some(
          (a) =>
            a.type === "playBattle" &&
            (a.zone === 1 || a.zone === 2) &&
            a.zone !== zone &&
            !dead2.has(a),
        ),
      ).toBe(true);
    });

    it("rule 17 (#288, 11.3): Dorat EBP02-058 [revenge] goes ahead of your own monster, where its advance crushes it, the nearest two empty zones first, never zone 8; nothing is played on top of your own Dorat while another zone is open", () => {
      expect(hasRevenge("EBP02-058")).toBe(true);
      expect(hasRevenge("EBP02-068")).toBe(false);
      const { state, p1 } = withGodzilla1995();
      // The opponent's monster out of zone 8's reach (rule 7 stays out).
      (state.players[1] as PlayerState).monsterPosition = 3;
      p1.monsterPosition = 3;
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
      p1.hand = [add(state, real("EBP02-058"), "P1")];
      const legal = getLegalActions(state, "P1");
      const plays = legal.filter(
        (a): a is Extract<typeof a, { type: "playBattle" }> =>
          a.type === "playBattle",
      );
      expect(plays.some((a) => a.zone > 3 && a.zone < 8)).toBe(true);
      const dead = cardRulesDead(state, legal, "P1");
      for (const a of plays)
        // The nearest two ahead: a tester's zones 4-5 landmine, with the monster in zone 3.
        expect(dead.has(a)).toBe(!(a.zone === 4 || a.zone === 5));
      // Not paid for an invasion while another card can pay.
      p1.hand = [
        add(state, real("EBP02-058"), "P1"),
        add(state, real("ESD01-016"), "P1"),
      ];
      const legalPay = getLegalActions(state, "P1");
      const deadPay = cardRulesDead(state, legalPay, "P1");
      const pays = legalPay.filter((a) => a.type === "invade");
      expect(pays.length).toBe(2);
      for (const a of pays)
        expect(deadPay.has(a)).toBe(
          a.type === "invade" && a.cardInstanceId === p1.hand[0]!.instanceId,
        );
      p1.hand = [add(state, real("EBP02-058"), "P1")];
      // Over your own Dorat (zone 4): no, while zone 5 is open.
      p1.zones[4] = [[add(state, real("EBP02-058"), "P1")]];
      const legal2 = getLegalActions(state, "P1");
      const dead2 = cardRulesDead(state, legal2, "P1");
      for (const a of legal2)
        if (a.type === "playBattle" && a.zone === 4)
          expect(dead2.has(a)).toBe(true);
    });

    it("#289 (a tester's record): Mecha-King Ghidorah EBP02-068 still goes in the opponent monster's column when your own Dorat (rule 17's [revenge]) is there, and not to zone 8", () => {
      const { state, p1 } = withGodzilla1995();
      const opponent = state.players[1] as PlayerState;
      opponent.monsterPosition = 6;
      p1.monsterPosition = 4;
      p1.discard = Array.from({ length: 9 }, () =>
        add(state, real("EBP02-047"), "P1"),
      );
      p1.hand = [add(state, real("EBP02-068"), "P1")];
      for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
      const first = getLegalActions(state, "P1").filter(
        (a): a is Extract<typeof a, { type: "playBattle" }> =>
          a.type === "playBattle",
      );
      const column = first.find((a) => {
        const top = advanceToDecision(
          applyAction(state, a),
        ).players[1]!.invadingMonsterZone.at(-1)!;
        return hasFlag(
          advanceToDecision(applyAction(state, a)),
          top,
          "cannotInvade",
        );
      });
      if (!column) throw new Error("no column zone");
      // Your own Dorat in the column zone and in zone 8.
      p1.zones[column.zone] = [[add(state, real("EBP02-058"), "P1")]];
      p1.zones[8] = [[add(state, real("EBP02-058"), "P1")]];
      const legal = getLegalActions(state, "P1");
      const dead = cardRulesDead(state, legal, "P1");
      for (const a of legal)
        if (a.type === "playBattle")
          expect(dead.has(a)).toBe(a.zone !== column.zone);
    });

    it("rule 18 (#290, 10.5.2.2.1): King Ghidorah (1991) EBP02-049 takes the hand discard over the mill, unless only the mill lets this turn's Mecha-King play happen", () => {
      const at = (
        discardCount: number,
        mecha = "EBP02-068",
        options: CardRulesOptions = {},
      ) => {
        const { state, p1 } = withGodzilla1995();
        const opponent = state.players[1] as PlayerState;
        // Mecha-King's rank must fit the opponent monster's zone (8.2.1): zone 6.
        opponent.monsterPosition = 6;
        p1.invadingMonsterZone = [
          add(state, real("EBP02-047"), "P1"),
          add(state, real("EBP02-048"), "P1"),
          add(state, real("EBP02-049"), "P1"),
        ];
        p1.hand = [
          add(state, real("EBP02-049"), "P1"),
          add(state, real(mecha), "P1"),
        ];
        // King Ghidorah cards in the discard pile, and on top of the deck for the mill.
        p1.discard = Array.from({ length: discardCount }, () =>
          add(state, real("EBP02-047"), "P1"),
        );
        p1.deck = [
          ...Array.from({ length: 3 }, () =>
            add(state, real("EBP02-047"), "P1"),
          ),
          ...p1.deck,
        ];
        opponent.hand = Array.from({ length: 6 }, () =>
          add(state, real("ESD01-016"), "P2"),
        );
        for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
          opponent.zones[z] = [];
          p1.zones[z] = [];
        }
        const play = getLegalActions(state, "P1").find(
          (a) => a.type === "playMonster",
        );
        if (!play) throw new Error("no stack");
        let s = advanceToDecision(applyAction(state, play));
        for (
          let i = 0;
          i < 4 && s.pendingChoice && s.pendingChoice.kind !== "option";
          i++
        ) {
          const c = s.pendingChoice;
          s = advanceToDecision(
            applyAction(s, {
              type: "choose",
              player: c.player,
              choiceId: c.id,
              optionId: c.options[0]!.id,
            }),
          );
        }
        expect(s.pendingChoice?.kind).toBe("option");
        const legal = getLegalActions(s, "P1");
        const mode = (i: number) =>
          legal.find((a) => a.type === "choose" && a.optionId === String(i))!;
        const dead = cardRulesDead(s, legal, "P1", undefined, options);
        return { discard: dead.has(mode(1)), mill: dead.has(mode(2)) };
      };
      // 9 in the discard pile: Mecha-King at rank 23 - 18 = 5 fits zone 6 either way, so the
      // hand discard; the mill is left out.
      expect(at(9)).toEqual({ discard: false, mill: true });
      // 7: rank 9, too high until the mill's 3 King Ghidorah cards (rank 3): the mill stays.
      expect(at(7).mill).toBe(false);
      // #818 (`mechaKingEbp05`): Mecha-King Ghidorah EBP05-049, the same play rule, counts too.
      expect(at(9, "EBP05-049")).toEqual({ discard: false, mill: true });
      expect(at(7, "EBP05-049").mill).toBe(false);
      // With no Mecha-King in hand at all, the mill is left out.
      expect(at(7, "ESD01-016").mill).toBe(true);
      // (Switch off can't be told apart here: playing EBP05-049 after the mill also reaches the
      // counter, which rule 18 counts on its own. `cfPlay.test.ts` checks the off list.)
    });
  },
);

describe("Wrangler group 1: Godzilla Landing EBP01-030 (Nov 19)", () => {
  const landing = (state: GameState) => {
    const legal = getLegalActions(state, "P1");
    const a = legal.find((x) => x.type === "activateStrategy");
    if (!a) throw new Error("Godzilla Landing can't be activated here");
    return { legal, a };
  };

  it("card rule 33 (#419): no Landing at a monster already in zone 8, where its push can't move it", () => {
    const { state, p1 } = withGodzilla1995();
    const opp = state.players[1] as PlayerState;
    opp.monsterPosition = 8;
    // Zone 8 blocked, so the #275 rule alone would let it go.
    p1.zones[8] = [[add(state, { ...real("ESD01-008"), rank: 1 }, "P1")]];
    p1.hand = [add(state, real("EBP01-030"), "P1")];
    const { legal, a } = landing(state);
    // As the bot runs: card rule 22b (\`targetAll\`) is off by default, so it doesn't catch this.
    const dead = (landingZone8: boolean, l = legal) =>
      cardRulesDead(state, l, "P1", undefined, {
        targetAll: false,
        landingZone8,
      });
    expect(dead(true).has(a)).toBe(true);
    expect(dead(false).has(a)).toBe(false);
    // One zone short, the push moves it: rule 33 doesn't apply.
    opp.monsterPosition = 7;
    const short = landing(state);
    expect(dead(true, short.legal).has(short.a)).toBe(false);
  });

  it("card rule 34 (#364, #380): a Landing after which the counter is made is the one favored", () => {
    const { state, p1 } = withGodzilla1995();
    const opp = state.players[1] as PlayerState;
    opp.monsterPosition = 6;
    p1.hand = [add(state, real("EBP01-030"), "P1")];
    // No counter power at all: nothing after it makes the counter.
    for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
    const none = landing(state);
    expect(landingIntoCounter(state, none.legal, "P1")).toEqual([]);
    // Counter power far past their threat: the counter is made after it.
    p1.zones[8] = [[add(state, { ...real("ESD01-012"), rank: 1 }, "P1")]];
    p1.zones[7] = [[add(state, { ...real("ESD01-012"), rank: 1 }, "P1")]];
    p1.zones[5] = [[add(state, { ...real("ESD01-012"), rank: 1 }, "P1")]];
    p1.zones[4] = [[add(state, { ...real("ESD01-012"), rank: 1 }, "P1")]];
    opp.rage = 0;
    const made = landing(state);
    // One action per strategy zone it can go into: each is favored.
    const into = landingIntoCounter(state, made.legal, "P1");
    expect(into).toContain(made.a);
    expect(into.every((x) => x.type === "activateStrategy")).toBe(true);
    // At zone 8 it can't push, so it isn't favored.
    opp.monsterPosition = 8;
    const stuck = landing(state);
    expect(landingIntoCounter(state, stuck.legal, "P1")).toEqual([]);
  });
});

describe("#503a (`pushCounterOnly`): card rule 42, push only when the counter comes the same turn", () => {
  it("a push strategy is read from card data: Godzilla Landing (an advance, 5.13.1) and The Slithering Disaster (a vertical move); Heat Ray isn't one", () => {
    expect(isPushStrategy("EBP01-030")).toBe(true);
    expect(isPushStrategy("EBP04-078")).toBe(true);
    expect(isPushStrategy("ESD01-016")).toBe(false);
  });

  it("a push the counter follows goes to `into`, one it doesn't to `idle`; at zone 8 neither (7.4.3)", () => {
    const { state, p1 } = withGodzilla1995();
    const opp = state.players[1] as PlayerState;
    opp.monsterPosition = 6;
    p1.hand = [add(state, real("EBP01-030"), "P1")];
    for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
    const legal = () => getLegalActions(state, "P1");
    const empty = pushesIntoCounter(state, legal(), "P1");
    expect(empty.into).toEqual([]);
    expect(empty.idle.length).toBeGreaterThan(0);
    for (const z of [8, 7, 5, 4] as const)
      p1.zones[z] = [[add(state, { ...real("ESD01-012"), rank: 1 }, "P1")]];
    opp.rage = 0;
    const made = pushesIntoCounter(state, legal(), "P1");
    expect(made.into.length).toBeGreaterThan(0);
    expect(made.idle).toEqual([]);
    opp.monsterPosition = 8;
    expect(pushesIntoCounter(state, legal(), "P1")).toEqual({
      into: [],
      idle: [],
    });
  });
});

describe("#622 (R-80, `removalBoost`): card rule 35 counts the counter power a target adds to its owner's other cards", () => {
  it("City of Tokyo ESD01-010 prints 0 counter power but its two bonuses add up to 10,000 (10.8.1 layer 5 modifiers)", () => {
    expect(boostOf("ESD01-010")).toBe(10000);
    // A plain battle card adds nothing to others.
    expect(boostOf("ESD01-012")).toBe(0);
  });

  it("the tester's game (a253cfd6 move 61): Heat Ray on City of Tokyo is argued against by its printed counter power, and isn't with `removalBoost`", () => {
    const position = JSON.parse(
      readFileSync(
        new URL(
          "../../../tools/bots/positions/heisei-622-at-61.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as { record: GameRecord };
    const state = replayAll(position.record).at(-1) as GameState;
    const me = state.turnPlayer as PlayerId;
    const legal = getLegalActions(state, me);
    const heatRay = legal.filter((a) => a.type === "activateStrategy");
    expect(heatRay.length).toBeGreaterThan(0);
    const old = removalBelowPrice(
      state,
      legal,
      me,
      REMOVAL_PRICE_MEASURED,
      true,
      false,
    );
    for (const a of heatRay) expect(old).toContain(a);
    const now = removalBelowPrice(
      state,
      legal,
      me,
      REMOVAL_PRICE_MEASURED,
      true,
      true,
    );
    for (const a of heatRay) expect(now).not.toContain(a);
  });
});
