import { readFileSync } from "node:fs";
import type { Card } from "@gojisim/cards";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import { getAllCards } from "@gojisim/cards/test-decks";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type CardInstance,
  type GameState,
  getLegalActions,
  type PlayerSetup,
  type PlayerState,
  startGame,
  type ZoneNumber,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { counterPlays, finalCounterPlays } from "./cardRules";
import { blunderAllowed, ISMCTS_DEFAULTS, withPrunes } from "./ismcts";
import { counters } from "./rules";
import type { Decklist } from "./types";
import { DESPAIR, GAM } from "./wranglerPlan";
import {
  GODZILLA_1954_WIPE,
  KING,
  LANDING,
  SLITHERING,
  wranglerV2Verdict,
} from "./wranglerPlanV2";

/** The Wrangler plan v2 (Nov 13): its lines on built positions. */

function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(`../../cards/data/decks/${file}`, import.meta.url);
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}
const real = (number: string): Card =>
  getAllCards().find(
    (c) => c.cardNumber === number && c.parentId === null,
  ) as Card;

/** 2N1XB's shape: the Wrangler monster deck and core cards. */
const WRANGLER: Decklist = (() => {
  const main = [
    "EBP01-075",
    "EBP01-073",
    "ESC01-004",
    "EBP01-030",
    "EBP03-004",
    "EBP01-015",
    "EBP01-004",
  ].flatMap((n) => [real(n), real(n), real(n)]);
  while (main.length < 50) main.push(real("EBP01-002"));
  return {
    monsterDeck: ["EBP01-001", "ESD01-002", "EBP01-008", "EBP01-010"].map(real),
    mainDeck: main,
  };
})();

let nextId = 960000;
function add(state: GameState, card: Card, owner: string): CardInstance {
  state.cards = { ...state.cards, [card.id]: card };
  return { instanceId: `w${nextId++}`, cardId: card.id, owner };
}

/** P1's main phase on `turn`: P1's monster in `at` (top EBP01-010), P2's in `oppAt`, P1's hand. */
function position(hand: string[], at: ZoneNumber, oppAt: ZoneNumber, turn = 5) {
  const decks: [PlayerSetup, PlayerSetup] = [
    { id: "P1", ...official("esd01-starter.txt") },
    { id: "P2", ...official("esd02-starter.txt") },
  ];
  let state = advanceToDecision(startGame({ seed: "wrangler-v2", decks }));
  while (state.turnPlayer !== "P1" || state.pendingChoice) {
    const decider = state.pendingChoice?.player ?? state.turnPlayer;
    const choice = state.pendingChoice;
    state = advanceToDecision(
      applyAction(
        state,
        choice
          ? {
              type: "choose",
              player: decider,
              choiceId: choice.id,
              optionId: choice.options[0]!.id,
            }
          : { type: "pass", player: decider },
      ),
    );
  }
  const [p1, p2] = state.players as [PlayerState, PlayerState];
  state.turn = turn;
  p1.invadingMonsterZone = [add(state, real("EBP01-010"), "P1")];
  p1.monsterPosition = at;
  p1.hand = hand.map((n) => add(state, real(n), "P1"));
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    p1.zones[z] = [];
    p2.zones[z] = [];
  }
  p2.monsterPosition = oppAt;
  return { state, p1, p2 };
}

const ofCard = (state: GameState, p1: PlayerState, a: Action) =>
  "cardInstanceId" in a
    ? state.cards[
        p1.hand.find((c) => c.instanceId === a.cardInstanceId)?.cardId ?? -1
      ]?.deckCardNumber
    : undefined;

describe("the Wrangler plan v2", () => {
  it("don't race: an invasion that doesn't win this turn is argued against; one that wins isn't", () => {
    const early = position(["EBP01-002"], 3, 2);
    const legal = getLegalActions(early.state, "P1");
    const invades = legal.filter((a) => a.type === "invade");
    expect(invades.length).toBeGreaterThan(0);
    const { against } = wranglerV2Verdict(early.state, legal, "P1", WRANGLER);
    for (const a of invades) expect(against.has(a)).toBe(true);
    // From zone 8 with the opponent's zone 8 empty, the invasion wins (5.13.1.1.2).
    const win = position(["EBP01-002"], 8, 2);
    const legalWin = getLegalActions(win.state, "P1");
    const winInvades = legalWin.filter((a) => a.type === "invade");
    expect(winInvades.length).toBeGreaterThan(0);
    const v = wranglerV2Verdict(win.state, legalWin, "P1", WRANGLER);
    for (const a of winInvades) expect(v.against.has(a)).toBe(false);
  });

  it("#317 (v2.1): a push (Godzilla Landing) is argued against unless a follow-up comes this turn: the counter, or a rank 7-8 battle card; trampling alone isn't one", () => {
    // v2.2's rule (`v23: false`); v2.3 takes the counter alone as a follow-up (test below).
    const landings = (state: GameState, p1: PlayerState, v23 = false) => {
      const legal = getLegalActions(state, "P1");
      const found = legal.filter(
        (a) =>
          a.type === "activateStrategy" && ofCard(state, p1, a) === LANDING,
      );
      expect(found.length).toBeGreaterThan(0);
      const { against } = wranglerV2Verdict(
        state,
        legal,
        "P1",
        WRANGLER,
        undefined,
        { v23: v23 },
      );
      return found.map((a) => against.has(a));
    };
    // Nothing after it: argued against.
    const plain = position([LANDING], 4, 2);
    for (const a of landings(plain.state, plain.p1)) expect(a).toBe(true);
    // Their own battle card in zone 3: the push makes them trample it, but nothing follows.
    const trample = position([LANDING], 4, 2);
    trample.p2.zones[3] = [[add(trample.state, real("ESD02-012"), "P2")]];
    for (const a of landings(trample.state, trample.p1)) expect(a).toBe(true);
    // Their monster in zone 7: the push takes it to zone 8, where the rank 8 King can be played
    // (8.2.1). Without the King in hand, the same push is argued against.
    const king = position([LANDING, KING], 4, 7);
    for (const a of landings(king.state, king.p1)) expect(a).toBe(false);
    // v2.3: a rank 7-8 play after the push isn't a follow-up any more, only the counter.
    for (const a of landings(king.state, king.p1, true)) expect(a).toBe(true);
    const noKing = position([LANDING], 4, 7);
    for (const a of landings(noKing.state, noKing.p1)) expect(a).toBe(true);
    // `v21: false` (the paired check's control) is v2: the trample alone allows it.
    const legalT = getLegalActions(trample.state, "P1");
    const v2 = wranglerV2Verdict(
      trample.state,
      legalT,
      "P1",
      WRANGLER,
      undefined,
      { v21: false },
    );
    for (const a of legalT)
      if (
        a.type === "activateStrategy" &&
        ofCard(trample.state, trample.p1, a) === LANDING
      )
        expect(v2.against.has(a)).toBe(false);
  });

  it("#381 (a tester's record e09f7ade move 14): an invasion that reaches The Slithering Disaster's zone, then the push and two battle cards make the counter this turn, is taken over raging; paid with the card the counter needs, or with no counter after, it isn't", () => {
    const setUp = (gams: number) => {
      const pos = position(
        [SLITHERING, GODZILLA_1954_WIPE, ...Array(gams).fill(GAM)],
        4,
        4,
        7,
      );
      // Their rage: a threat one GAM (10,000) can't counter and two can.
      pos.p2.rage = 2;
      // GAM can be played with 8+ monster cards in the discard pile.
      pos.p1.discard = Array.from({ length: 8 }, () =>
        add(pos.state, real("EBP01-002"), "P1"),
      );
      return pos;
    };
    const judge = (gams: number, pushLine = true) => {
      const { state, p1 } = setUp(gams);
      const legal = getLegalActions(state, "P1");
      const { against } = wranglerV2Verdict(
        state,
        legal,
        "P1",
        WRANGLER,
        undefined,
        { bioHard: false, pushLine: pushLine },
      );
      const invade = (n: string) =>
        legal.filter((a) => a.type === "invade" && ofCard(state, p1, a) === n);
      return {
        payWipe: invade(GODZILLA_1954_WIPE).map((a) => against.has(a)),
        payGam: invade(GAM).map((a) => against.has(a)),
        rage: legal
          .filter((a) => a.type === "gainRage")
          .map((a) => against.has(a)),
      };
    };
    const line = judge(2);
    expect(line.payWipe.length).toBeGreaterThan(0);
    for (const d of line.payWipe) expect(d).toBe(false);
    for (const d of line.rage) expect(d).toBe(true);
    // Paying with a GAM leaves one: not enough for the counter, so that invasion still waits.
    for (const d of line.payGam) expect(d).toBe(true);
    // One GAM in hand: no counter after the push, no line; don't race again.
    const short = judge(1);
    for (const d of short.payWipe) expect(d).toBe(true);
    // `wranglerPushLine: false` (the paired check's control).
    const off = judge(2, false);
    for (const d of off.payWipe) expect(d).toBe(true);
  });

  it("Kings go in zones 1, 2 or 8, off the bot's own monster's path", () => {
    const { state, p1 } = position([KING], 3, 8);
    const legal = getLegalActions(state, "P1");
    const kings = legal.filter(
      (a): a is Extract<Action, { type: "playBattle" }> =>
        a.type === "playBattle" && ofCard(state, p1, a) === KING,
    );
    expect(kings.some((a) => [1, 2, 8].includes(a.zone))).toBe(true);
    const { against } = wranglerV2Verdict(state, legal, "P1", WRANGLER);
    for (const a of kings)
      expect(against.has(a)).toBe(![1, 2, 8].includes(a.zone));
  });

  it("churn from turn 1: rage discards over passing, but the held Godzilla (1954) EBP01-004 stays until a King is out (v2.2; v2.3 pitches it too)", () => {
    const { state, p1 } = position(["EBP01-002", GODZILLA_1954_WIPE], 1, 1, 1);
    const legal = getLegalActions(state, "P1");
    const { against, rescued } = wranglerV2Verdict(
      state,
      legal,
      "P1",
      WRANGLER,
      undefined,
      { v23: false },
    );
    // v2.3: every monster card but Godzilla (2004) is pitched, Godzilla (1954) EBP01-004 too.
    const v23 = wranglerV2Verdict(state, legal, "P1", WRANGLER);
    for (const a of legal)
      if (a.type === "gainRage") expect(v23.rescued.has(a)).toBe(true);
    for (const a of legal) {
      if (a.type === "pass") expect(against.has(a)).toBe(true);
      if (a.type === "gainRage") {
        const n = ofCard(state, p1, a);
        expect(rescued.has(a)).toBe(n !== GODZILLA_1954_WIPE);
      }
    }
  });

  it("#316 (v2.1): with a King in zones 1-5 under 3 rage, passing is argued against while a rage discard is left, a held card's too", () => {
    // Only the held Godzilla (2004) EBP01-008 to discard: v2 let the bot pass at 2 rage.
    const { state, p1 } = position(["EBP01-008"], 3, 2);
    p1.zones[1] = [[add(state, real(KING), "P1")]];
    p1.rage = 2;
    const legal = getLegalActions(state, "P1");
    const rage = legal.filter((a) => a.type === "gainRage");
    expect(rage.length).toBeGreaterThan(0);
    const { against, rescued } = wranglerV2Verdict(
      state,
      legal,
      "P1",
      WRANGLER,
    );
    for (const a of legal)
      if (a.type === "pass") expect(against.has(a)).toBe(true);
    for (const a of rage) {
      expect(against.has(a)).toBe(false);
      expect(rescued.has(a)).toBe(true);
    }
    // At 3 rage the King is protected: passing is fine.
    p1.rage = 3;
    const done = wranglerV2Verdict(state, legal, "P1", WRANGLER);
    for (const a of legal)
      if (a.type === "pass") expect(done.against.has(a)).toBe(false);
  });

  it("#321 (v2.1): discarding down (5.7.2), a spare monster card goes, not Godzilla Landing or another key card", () => {
    const { state, p1 } = position([LANDING, KING, "EBP01-002"], 3, 2);
    const options = p1.hand.map((c) => ({
      id: c.instanceId,
      cardId: c.cardId,
      abilityId: null,
    }));
    state.pendingChoice = {
      id: 99,
      player: "P1",
      kind: "target",
      rule: "5.7.2",
      options,
      private: true,
    };
    const picks: Action[] = options.map((o) => ({
      type: "choose",
      player: "P1",
      choiceId: 99,
      optionId: o.id,
    }));
    const { against } = wranglerV2Verdict(state, picks, "P1", WRANGLER);
    const of = (a: Action) =>
      a.type === "choose"
        ? state.cards[options.find((o) => o.id === a.optionId)!.cardId]
            ?.deckCardNumber
        : undefined;
    for (const a of picks)
      expect(against.has(a)).toBe(of(a) === LANDING || of(a) === KING);
    // With no spare monster card, nothing is argued against (one of them has to go).
    const keys = picks.filter((a) => of(a) !== "EBP01-002");
    const none = wranglerV2Verdict(state, keys, "P1", WRANGLER);
    for (const a of keys) expect(none.against.has(a)).toBe(false);
  });

  it("#318 (v2.2): with no battle card in hand, dig: Despair even for no value over passing (the end phase draws up to the hand size, 7.5.4); the held cards stay", () => {
    // Despair (no Mecha-King to hit) and the held Godzilla (2004) EBP01-008: v2.1 lets the bot pass.
    const { state, p1 } = position([DESPAIR, "EBP01-008"], 3, 2);
    const legal = getLegalActions(state, "P1");
    const despair = legal.filter(
      (a) => a.type === "activateStrategy" && ofCard(state, p1, a) === DESPAIR,
    );
    expect(despair.length).toBeGreaterThan(0);
    const dig = wranglerV2Verdict(state, legal, "P1", WRANGLER);
    for (const a of legal)
      if (a.type === "pass") expect(dig.against.has(a)).toBe(true);
    for (const a of despair) expect(dig.rescued.has(a)).toBe(true);
    // The held card isn't raged away for it.
    for (const a of legal)
      if (a.type === "gainRage") expect(dig.rescued.has(a)).toBe(false);
    // v2.1 (`v22: false`): passing stays.
    const v21 = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
      v22: false,
    });
    for (const a of legal)
      if (a.type === "pass") expect(v21.against.has(a)).toBe(false);
    // With a battle card in hand (an answer), no dig.
    p1.hand.push(add(state, real(KING), "P1"));
    const held = getLegalActions(state, "P1");
    const answer = wranglerV2Verdict(state, held, "P1", WRANGLER);
    for (const a of held)
      if (a.type === "pass") expect(answer.against.has(a)).toBe(false);
  });

  it("v2.2 (a tester's notes, point 7): at Despair's target pick, a battle card in your monster's column goes before others in reach", () => {
    const { state, p1, p2 } = position([DESPAIR], 3, 2);
    p1.rage = 2;
    // Your monster in zone 3: their zone 3 is in its column, their zone 1 isn't (no Mecha-King).
    const aligned = add(state, real("ESD02-012"), "P2");
    const other = add(state, real("ESD02-012"), "P2");
    p2.zones[3] = [[aligned]];
    p2.zones[1] = [[other]];
    const despair = getLegalActions(state, "P1").find(
      (a) => a.type === "activateStrategy" && ofCard(state, p1, a) === DESPAIR,
    )!;
    const pick = advanceToDecision(applyAction(state, despair));
    expect(pick.pendingChoice?.kind).toBe("target");
    const legal = getLegalActions(pick, "P1");
    const option = (id: string) =>
      legal.find((a) => a.type === "choose" && a.optionId === id)!;
    expect(option(aligned.instanceId)).toBeDefined();
    expect(option(other.instanceId)).toBeDefined();
    const { against } = wranglerV2Verdict(pick, legal, "P1", WRANGLER);
    expect(against.has(option(aligned.instanceId))).toBe(false);
    expect(against.has(option(other.instanceId))).toBe(true);
    // v2.1 (`v22: false`): no preference.
    const v21 = wranglerV2Verdict(pick, legal, "P1", WRANGLER, undefined, {
      v22: false,
    });
    expect(v21.against.has(option(other.instanceId))).toBe(false);
  });

  it("v2.2 (point 2): with Godzilla (2023) ESD01-002 on top and a King short of 3 rage, an invasion for its fetch, paying with a strategy it doesn't need, isn't argued against; paying with a key card still is", () => {
    const { state, p1 } = position([SLITHERING, LANDING], 3, 2);
    p1.invadingMonsterZone = [add(state, real("ESD01-002"), "P1")];
    p1.zones[1] = [[add(state, real(KING), "P1")]];
    p1.rage = 0;
    const legal = getLegalActions(state, "P1");
    const invade = (n: string) =>
      legal.filter((a) => a.type === "invade" && ofCard(state, p1, a) === n);
    expect(invade(SLITHERING).length).toBeGreaterThan(0);
    expect(invade(LANDING).length).toBeGreaterThan(0);
    const { against } = wranglerV2Verdict(state, legal, "P1", WRANGLER);
    for (const a of invade(SLITHERING)) expect(against.has(a)).toBe(false);
    for (const a of invade(LANDING)) expect(against.has(a)).toBe(true);
    // v2.1 (`v22: false`, and #418's spare cost off): don't race, so both are argued against.
    const v21 = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
      v22: false,
      spareCost: false,
    });
    for (const a of invade(SLITHERING)) expect(v21.against.has(a)).toBe(true);
  });

  it("#425 (a tester's record 9a35a4c6 move 37): Kings to be played count for v2.2's fetch invasion; the one that reaches 3 rage (two zones, two fetches) is taken over tagging out", () => {
    const judge = (fetchRage: boolean) => {
      const { state, p1 } = position(
        [KING, KING, KING, DESPAIR, "EBP01-008"],
        4,
        8,
        12,
      );
      p1.invadingMonsterZone = ["EBP01-001", "ESD01-002"].map((n) =>
        add(state, real(n), "P1"),
      );
      // The rank III burst Godzilla (2023) the invasion fetches, in the deck.
      p1.deck.unshift(
        ...Array.from({ length: 3 }, () => add(state, real("ESD01-006"), "P1")),
      );
      p1.rage = 0;
      const legal = getLegalActions(state, "P1");
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        fetchRage,
      });
      const invade = (n: string) =>
        legal
          .filter((a) => a.type === "invade" && ofCard(state, p1, a) === n)
          .map((a) => v.against.has(a));
      return {
        payKing: invade(KING),
        payDespair: invade(DESPAIR),
        tagOut: legal
          .filter((a) => a.type === "playMonster")
          .map((a) => v.against.has(a)),
      };
    };
    const on = judge(true);
    // A King has invasion icon 2: two zones, two fetches, three monster cards for 3 rage.
    expect(on.payKing.length).toBeGreaterThan(0);
    for (const d of on.payKing) expect(d).toBe(false);
    // Despair has icon 1: one fetch, 2 rage, short of 3.
    for (const d of on.payDespair) expect(d).toBe(true);
    expect(on.tagOut.length).toBeGreaterThan(0);
    for (const d of on.tagOut) expect(d).toBe(true);
    // `wranglerFetchRage: false` (the control): no King in zones 1-5, so no fetch invasion.
    const off = judge(false);
    for (const d of off.payKing) expect(d).toBe(true);
    for (const d of off.tagOut) expect(d).toBe(false);
  });

  it("#418 (option a): early, an invasion paid with a spare strategy (The Slithering Disaster, a second Despair) is freed from don't race; one Despair, a monster card or a later rank isn't", () => {
    const judge = (
      hand: string[],
      top = "EBP01-001",
      spareCost = true,
      theirs?: Decklist,
    ) => {
      const { state, p1 } = position(hand, 2, 2, 4);
      p1.invadingMonsterZone = [add(state, real(top), "P1")];
      const legal = getLegalActions(state, "P1");
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, theirs, {
        spareCost,
      });
      return (n: string) =>
        legal
          .filter((a) => a.type === "invade" && ofCard(state, p1, a) === n)
          .map((a) => v.against.has(a));
    };
    const early = judge([SLITHERING, DESPAIR, "EBP01-002"]);
    expect(early(SLITHERING).length).toBeGreaterThan(0);
    for (const d of early(SLITHERING)) expect(d).toBe(false);
    // One Despair: the plan keeps it. A monster card goes for rage, not as a cost.
    for (const d of early(DESPAIR)) expect(d).toBe(true);
    for (const d of early("EBP01-002")) expect(d).toBe(true);
    // A second Despair is a spare.
    for (const d of judge([DESPAIR, DESPAIR])(DESPAIR)) expect(d).toBe(false);
    // Later (rank IV): don't race as before.
    for (const d of judge([SLITHERING], "EBP01-010")(SLITHERING))
      expect(d).toBe(true);
    // `wranglerSpareCost: false` (the control).
    for (const d of judge([SLITHERING], "EBP01-001", false)(SLITHERING))
      expect(d).toBe(true);
    // #434's check: against Tangler (Godzilla (2002) and Entangling Fear) nothing is spare: The
    // Slithering Disaster lifts their low monster into counter range.
    const tangler = {
      monsterDeck: ["EBP03-014", "EBP03-015"].map(real),
      mainDeck: ["EBP04-081"].map(real),
    } as unknown as Decklist;
    for (const d of judge([SLITHERING], "EBP01-001", true, tangler)(SLITHERING))
      expect(d).toBe(true);
    for (const d of judge(
      [DESPAIR, DESPAIR],
      "EBP01-001",
      true,
      tangler,
    )(DESPAIR))
      expect(d).toBe(true);
  });

  it("#442 (a tester's record 962de209 move 18): at 1 rage with the rank II Godzilla (2023) on top, an invasion whose fetches bring the rage to 2 for Despair goes first; Despair now (it would do nothing) waits", () => {
    const judge = (fetchDespair: boolean) => {
      const { state, p1, p2 } = position([DESPAIR, KING], 4, 4, 7);
      p1.invadingMonsterZone = ["EBP01-001", "ESD01-002"].map((n) =>
        add(state, real(n), "P1"),
      );
      p1.deck.unshift(
        ...Array.from({ length: 3 }, () => add(state, real("ESD01-006"), "P1")),
      );
      p1.rage = 1;
      // Their GAM in zone 2, at or before your monster's zone: Despair's target.
      p2.zones[2] = [[add(state, real(GAM), "P2")]];
      const legal = getLegalActions(state, "P1");
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        fetchDespair,
      });
      const of = (pick: (a: Action) => boolean) =>
        legal.filter(pick).map((a) => v.against.has(a));
      return {
        despair: of(
          (a) =>
            a.type === "activateStrategy" && ofCard(state, p1, a) === DESPAIR,
        ),
        payKing: of(
          (a) => a.type === "invade" && ofCard(state, p1, a) === KING,
        ),
      };
    };
    const on = judge(true);
    expect(on.despair.length).toBeGreaterThan(0);
    expect(on.payKing.length).toBeGreaterThan(0);
    for (const d of on.despair) expect(d).toBe(true);
    for (const d of on.payKing) expect(d).toBe(false);
    // `wranglerFetchDespair: false` (the control).
    for (const d of judge(false).despair) expect(d).toBe(false);
  });

  it("v2.2 (point 10): Godzilla Against Mechagodzilla's rage reset is saved when it doesn't make the counter", () => {
    const { state, p1 } = position([LANDING], 3, 2);
    p1.zones[1] = [[add(state, real(GAM), "P1")]];
    for (let i = 0; i < 8; i++)
      p1.discard.push(add(state, real("EBP01-002"), "P1"));
    const invade = getLegalActions(state, "P1").find(
      (a) => a.type === "invade",
    )!;
    let s = advanceToDecision(applyAction(state, invade));
    // Answer any of the bot's own picks before GAM's (first option).
    for (let i = 0; i < 5 && s.pendingChoice?.kind !== "confirm"; i++) {
      const next = getLegalActions(s, "P1").find((a) => a.type === "choose");
      if (!next) break;
      s = advanceToDecision(applyAction(s, next));
    }
    expect(s.pendingChoice?.kind).toBe("confirm");
    const legal = getLegalActions(s, "P1");
    const yes = legal.find((a) => a.type === "choose" && a.optionId === "yes")!;
    const { against } = wranglerV2Verdict(s, legal, "P1", WRANGLER);
    expect(against.has(yes)).toBe(true);
  });

  it("#388 (a tester's record e63fd137 move 97): with GAM up and their King protected by their rage, the invasion whose reset (10.5.4's optional cost, yes) and then a rage destroy make the counter goes before raging", () => {
    const setUp = (theirRage: number) => {
      const pos = position(
        [
          LANDING,
          LANDING,
          SLITHERING,
          "EBP03-004",
          "EBP01-004",
          "EBP01-003",
          "ESC01-004",
        ],
        4,
        8,
        20,
      );
      const { state, p1, p2 } = pos;
      // The bot's Godzilla (2023) EBP01-010 on top (its rage destroy), a King, GAM in zone 8.
      p1.invadingMonsterZone = [
        "EBP01-001",
        "ESD01-002",
        "EBP01-008",
        "EBP01-008",
        "EBP01-010",
      ].map((n) => add(state, real(n), "P1"));
      p1.zones[2] = [[add(state, real(KING), "P1")]];
      p1.zones[8] = [[add(state, real(GAM), "P1")]];
      // Monster cards for GAM to put under it.
      p1.discard = Array.from({ length: 10 }, () =>
        add(state, real("EBP01-002"), "P1"),
      );
      p2.invadingMonsterZone = [
        "EBP01-001",
        "ESD01-002",
        "EBP01-008",
        "EBP01-008",
      ].map((n) => add(state, real(n), "P2"));
      // Their King, protected while their rage is 3 or more.
      p2.zones[1] = [[add(state, real(KING), "P2")]];
      p2.zones[4] = [
        [add(state, real(GAM), "P2"), add(state, real("EBP01-009"), "P2")],
      ];
      p2.rage = theirRage;
      return pos;
    };
    const judge = (theirRage: number, resetLine = true) => {
      const { state, p1 } = setUp(theirRage);
      const legal = getLegalActions(state, "P1");
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        resetLine,
      });
      const of = (t: Action["type"]) => legal.filter((a) => a.type === t);
      return {
        // Paid with a card the counter doesn't need.
        invade: of("invade")
          .filter((a) => ofCard(state, p1, a) !== "ESC01-004")
          .map((a) => v.against.has(a)),
        // Paid with the Godzilla (2023) ESC01-004 the counter needs.
        payCounterCard: of("invade")
          .filter((a) => ofCard(state, p1, a) === "ESC01-004")
          .map((a) => v.against.has(a)),
        rage: of("gainRage").map((a) => v.against.has(a)),
        pass: of("pass").map((a) => v.against.has(a)),
      };
    };
    const line = judge(7);
    expect(line.invade.length).toBeGreaterThan(0);
    for (const d of line.invade) expect(d).toBe(false);
    for (const d of line.payCounterCard) expect(d).toBe(true);
    // Raging first would spend the destroy on the protected King, so it waits.
    expect(line.rage.length).toBeGreaterThan(0);
    for (const d of line.rage) expect(d).toBe(true);
    for (const d of line.pass) expect(d).toBe(true);
    // Their rage already 0: nothing to reset, no line.
    const none = judge(0);
    for (const d of none.invade) expect(d).toBe(true);
    // `wranglerResetLine: false` (the paired check's control): v2.1 rages to 3 first.
    const off = judge(7, false);
    for (const d of off.invade) expect(d).toBe(true);
    for (const d of off.rage) expect(d).toBe(false);

    // At the reset's prompt, v2.2 says yes: the counter follows it this turn.
    const prompt = (resetLine: boolean) => {
      const { state, p1 } = setUp(7);
      const invade = getLegalActions(state, "P1").find(
        (a) => a.type === "invade" && ofCard(state, p1, a) === LANDING,
      )!;
      const s = advanceToDecision(applyAction(state, invade));
      expect(s.pendingChoice?.kind).toBe("confirm");
      const legal = getLegalActions(s, "P1");
      const yes = legal.find(
        (a) => a.type === "choose" && a.optionId === "yes",
      )!;
      return wranglerV2Verdict(s, legal, "P1", WRANGLER, undefined, {
        resetLine,
      }).against.has(yes);
    };
    expect(prompt(true)).toBe(false);
    // Several searches of the reset line: about 5.1 s on CI's runners (past the 5 s default on
    // #550's first run), so 20 s.
  }, 20_000);

  it("#532 (a tester's record 96c27a8c moves 73 and 78): a GAM isn't played into their monster's column (4.4.5.4) while a safe zone is open and another card can block zone 8; Godzilla (2001) isn't discarded for rage while their GAM can still reset", () => {
    // Their monster in zone 8: your zones 3 and 8 are in its column.
    const keep = (safeZone = true) => {
      const { state, p1 } = position([GAM, "ESC01-004"], 3, 8);
      p1.discard = Array.from({ length: 10 }, () =>
        add(state, real("EBP01-002"), "P1"),
      );
      const legal = getLegalActions(state, "P1");
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        safeZone,
      });
      const gam = (z: number) =>
        legal.filter(
          (a) =>
            a.type === "playBattle" &&
            a.zone === z &&
            ofCard(state, p1, a) === GAM,
        );
      return { v, gam };
    };
    const on = keep();
    expect(on.gam(8).length).toBeGreaterThan(0);
    expect(on.gam(6).length).toBeGreaterThan(0);
    for (const a of on.gam(8)) expect(on.v.pruned?.has(a)).toBe(true);
    for (const a of on.gam(6)) expect(on.v.pruned?.has(a) ?? false).toBe(false);
    const off = keep(false);
    for (const a of off.gam(8))
      expect(off.v.pruned?.has(a) ?? false).toBe(false);

    // Their GAM on their board with nothing under it: Godzilla (2001) EBP03-004 stays in hand.
    const hold = (hand: string[], hold2001 = true) => {
      const { state, p1, p2 } = position(hand, 4, 3);
      p2.zones[2] = [[add(state, real(GAM), "P2")]];
      const legal = getLegalActions(state, "P1");
      // #384's tag-out off: it argues against raging here too, and this test is the hold alone.
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        hold2001,
        tagOut: false,
      });
      const rage = (n: string) =>
        legal.filter(
          (a) => a.type === "gainRage" && ofCard(state, p1, a) === n,
        );
      return { v, rage, legal };
    };
    const two = hold(["EBP03-004", "EBP01-002"]);
    for (const a of two.rage("EBP03-004"))
      expect(two.v.against.has(a)).toBe(true);
    // Only Godzilla (2001) left for rage: passing is allowed.
    const only = hold(["EBP03-004"]);
    for (const a of only.legal.filter((a) => a.type === "pass"))
      expect(only.v.rescued.has(a)).toBe(true);
    // `wranglerHold2001: false` (the paired check's control).
    const ctl = hold(["EBP03-004", "EBP01-002"], false);
    for (const a of ctl.rage("EBP03-004"))
      expect(ctl.v.against.has(a)).toBe(false);
  });

  it("#528 (`counterInvadeFirst`): an invasion that leads to the counter (here GAM's reset, 7.4.3) is one of rules 7 and 9's ways to it; without the switch, only plays from the board are", () => {
    const pos = position([LANDING, "EBP01-009", "EBP01-002"], 5, 7, 10);
    const { state, p1, p2 } = pos;
    p1.invadingMonsterZone = ["EBP01-001", "ESD01-002", "EBP01-008"].map((n) =>
      add(state, real(n), "P1"),
    );
    p1.zones[2] = [[add(state, real(GAM), "P1")]];
    p1.zones[8] = [[add(state, real(GAM), "P1")]];
    p1.discard = Array.from({ length: 10 }, () =>
      add(state, real("EBP01-002"), "P1"),
    );
    p2.rage = 5;
    const legal = getLegalActions(state, "P1");
    const invades = legal.filter((a) => a.type === "invade");
    expect(invades.length).toBeGreaterThan(0);
    const without = counterPlays(state, legal, "P1", true, false);
    for (const a of invades) expect(without.has(a)).toBe(false);
    const withInvade = counterPlays(state, legal, "P1", true, true);
    expect(invades.some((a) => withInvade.has(a))).toBe(true);
  });

  it("#535 (a tester's record 46656276 moves 16 and 22): with the rank I mill on top and a deck of monster cards, the plays toward a counter one rage short are favored; not with the odds low, nor with the switch off", () => {
    const judge = (monsterDeck: boolean, millChance = true) => {
      const { state, p1, p2 } = position(["ESC01-004", "ESC01-004"], 4, 6);
      // Your rank I Godzilla (1954) EBP01-001 on top at rage 2: its counter-phase mill would make
      // it 3, where each Godzilla (2023) ESC01-004 counts 10,000.
      p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
      p1.rage = 2;
      p1.deck = Array.from({ length: 10 }, () =>
        add(state, real(monsterDeck ? "EBP01-002" : "ESD01-016"), "P1"),
      );
      // Their Godzilla (1989), rank II, threat 15,000: 10,000 now, 20,000 with the third rage.
      p2.invadingMonsterZone = [add(state, real("ESD02-002"), "P2")];
      p2.rage = 0;
      const legal = getLegalActions(state, "P1");
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        millChance,
      });
      return legal
        .filter((a) => a.type === "playBattle")
        .map((a) => v.rescued.has(a));
    };
    const on = judge(true);
    expect(on.length).toBeGreaterThan(0);
    expect(on.some((d) => d)).toBe(true);
    // A deck of strategy cards: the mill rarely adds the rage, so nothing is favored for it.
    for (const d of judge(false)) expect(d).toBe(false);
    for (const d of judge(true, false)) expect(d).toBe(false);
  });

  it("#537 (a tester's record 46656276 move 63, Paul's option A): with the counter made (7.4.3), the rage churn stops: rage discards are argued against and passing is allowed; not while a King in zones 1-5 still needs its rage", () => {
    const judge = (kingZones: ZoneNumber[], stopChurn = true) => {
      // A battle card in hand (GAM), as in the record, so v2.2's dig (no battle card in hand)
      // isn't what decides.
      const { state, p1, p2 } = position(["EBP01-002", "EBP01-003", GAM], 4, 3);
      // Their Godzilla (1984), rank I, threat 6000, rage 0; your Kings (5000 each) make it.
      p2.invadingMonsterZone = [add(state, real("ESD02-001"), "P2")];
      p2.rage = 0;
      for (const z of kingZones) p1.zones[z] = [[add(state, real(KING), "P1")]];
      p1.rage = 0;
      const legal = getLegalActions(state, "P1");
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        stopChurn,
      });
      return {
        made: counters(state, "P1"),
        rage: legal
          .filter((a) => a.type === "gainRage")
          .map((a) => v.against.has(a)),
        passFreed: legal
          .filter((a) => a.type === "pass")
          .map((a) => v.rescued.has(a)),
      };
    };
    // Kings in zones 6, 7 and 8 (15,000): the counter is made, no King in zones 1-5.
    const made = judge([6, 7, 8]);
    expect(made.made).toBe(true);
    expect(made.rage.length).toBeGreaterThan(0);
    for (const d of made.rage) expect(d).toBe(true);
    for (const d of made.passFreed) expect(d).toBe(true);
    // A King in zone 1 under 3 rage: its rage comes first, so the churn goes on.
    const short = judge([1, 7, 8]);
    expect(short.made).toBe(true);
    for (const d of short.rage) expect(d).toBe(false);
    // `wranglerStopChurn: false` (the paired check's control): the churn as before.
    for (const d of judge([6, 7, 8], false).rage) expect(d).toBe(false);
  });

  it("#529 (a tester's record 96c27a8c move 36): at Godzilla (2023) ESD01-002's invading search (5.8.1), finding nothing is argued against while a card can be found; another ability's search isn't touched", () => {
    const { state } = position([], 5, 3);
    const judge = (abilityId: string, cards: number, fetchTake = true) => {
      const ids = Array.from({ length: cards }, (_, i) => `c${i}`);
      state.pendingChoice = {
        id: 98,
        player: "P1",
        kind: "target",
        rule: "5.8.1",
        options: [
          ...ids.map((id) => ({ id, cardId: 129, abilityId })),
          { id: "done", cardId: null, abilityId },
        ],
      } as unknown as GameState["pendingChoice"];
      const actions: Action[] = [...ids, "done"].map((optionId) => ({
        type: "choose",
        player: "P1",
        choiceId: 98,
        optionId,
      }));
      const v = wranglerV2Verdict(state, actions, "P1", WRANGLER, undefined, {
        fetchTake,
      });
      return {
        done: v.against.has(actions.at(-1)!),
        cards: actions.slice(0, -1).map((a) => v.against.has(a)),
      };
    };
    const fetch = judge("ESD01-002#invading-search", 2);
    expect(fetch.done).toBe(true);
    for (const d of fetch.cards) expect(d).toBe(false);
    // Nothing to find: "done" is the only answer, nothing argued against.
    expect(judge("ESD01-002#invading-search", 0).done).toBe(false);
    // Another ability's search: not this rule's.
    expect(judge("EBP02-052#search", 2).done).toBe(false);
    // `wranglerFetchTake: false` (the paired check's control).
    expect(judge("ESD01-002#invading-search", 2, false).done).toBe(false);
  });

  it("#507 (a tester's record b31fa960 move 52): with GAM's reset counter on, a rage whose Godzilla (2023) EBP01-010 destroy hits their card now goes first (rage, invade, rage); Godzilla (2001) stays while another card can go", () => {
    const setUp = () => {
      const pos = position(
        ["EBP01-002", "EBP01-003", "EBP03-004", "EBP01-075"],
        5,
        4,
        11,
      );
      const { state, p1, p2 } = pos;
      p1.zones[2] = [[add(state, real(GAM), "P1")]];
      p1.zones[8] = [[add(state, real(GAM), "P1")]];
      p1.discard = Array.from({ length: 10 }, () =>
        add(state, real("EBP01-002"), "P1"),
      );
      // Their Godzilla (2023) battle card where the rage destroy reaches it, as in the record.
      p2.zones[1] = [[add(state, real("ESC01-004"), "P2")]];
      p2.rage = 5;
      return pos;
    };
    const { state, p1 } = setUp();
    const legal = getLegalActions(state, "P1");
    const named = (type: Action["type"], n?: string) =>
      legal.filter(
        (a) =>
          a.type === type && (n === undefined || ofCard(state, p1, a) === n),
      );
    const v = wranglerV2Verdict(state, legal, "P1", WRANGLER);
    const pruned = (a: Action) => v.pruned?.has(a) ?? false;
    // #417's reset invasion is there (else this rule has nothing to order).
    const invades = named("invade");
    expect(invades.length).toBeGreaterThan(0);
    const rageFirst = [
      ...named("gainRage", "EBP01-002"),
      ...named("gainRage", "EBP01-003"),
    ];
    expect(rageFirst.length).toBeGreaterThan(0);
    for (const a of rageFirst) expect(pruned(a)).toBe(false);
    for (const a of invades) expect(pruned(a)).toBe(true);
    // The tag-out card isn't the rage discard while another card can go.
    for (const a of named("gainRage", "EBP03-004"))
      expect(pruned(a)).toBe(true);
    // `wranglerRageFirst: false` (the control): #417 as before, the invasion is taken.
    const off = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
      rageFirst: false,
    });
    for (const a of rageFirst) expect(off.pruned?.has(a)).toBe(true);
    expect(invades.some((a) => !(off.pruned?.has(a) ?? false))).toBe(true);
  });

  it("#543 (a tester's record 46656276 move 49, Ian): when the King makes the counter (7.4.3) without a GAM, the GAM plays are argued against and the King's are favored", () => {
    const judge = (saveGam = true) => {
      const { state, p1, p2 } = position([GAM, KING], 4, 8);
      p1.discard = Array.from({ length: 10 }, () =>
        add(state, real("EBP01-002"), "P1"),
      );
      // A 1000 card on board; their Godzilla (1984), threat 6000: the King's 5000 makes it.
      p1.zones[1] = [[add(state, real("ESD02-007"), "P1")]];
      p2.invadingMonsterZone = [add(state, real("ESD02-001"), "P2")];
      p2.rage = 0;
      const legal = getLegalActions(state, "P1");
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        saveGam,
      });
      const of = (n: string) =>
        legal.filter(
          (a) => a.type === "playBattle" && ofCard(state, p1, a) === n,
        );
      return { v, gam: of(GAM), king: of(KING) };
    };
    const on = judge();
    expect(on.gam.length).toBeGreaterThan(0);
    for (const a of on.gam) expect(on.v.against.has(a)).toBe(true);
    expect(on.king.some((a) => on.v.rescued.has(a))).toBe(true);
    // `wranglerSaveGam: false` (the control): only v2.3's zone rule speaks against some GAM plays.
    const off = judge(false);
    expect(off.gam.every((a) => off.v.against.has(a))).toBe(false);
  });

  it("#533 (card rule 36, `finalCounter`): with their monster deck empty, a way to the counter that wins the game (1.2.1.2) is found further than rules 7 and 9 look, invasions included; with monster cards left, it isn't looked for", () => {
    const setUp = (left: boolean) => {
      const pos = position([LANDING, "EBP01-009", "EBP01-002"], 5, 7, 10);
      const { state, p1, p2 } = pos;
      p1.invadingMonsterZone = ["EBP01-001", "ESD01-002", "EBP01-008"].map(
        (n) => add(state, real(n), "P1"),
      );
      p1.zones[2] = [[add(state, real(GAM), "P1")]];
      p1.zones[8] = [[add(state, real(GAM), "P1")]];
      p1.discard = Array.from({ length: 10 }, () =>
        add(state, real("EBP01-002"), "P1"),
      );
      p2.rage = 5;
      if (!left) p2.monsterDeck = [];
      return pos;
    };
    const last = setUp(false);
    expect(counters(last.state, "P1")).toBe(false);
    const legal = getLegalActions(last.state, "P1");
    const final = finalCounterPlays(last.state, legal, "P1");
    expect(final.size).toBeGreaterThan(0);
    // Their monster deck not empty: the counter doesn't end the game, so rule 36 stays out.
    const more = setUp(true);
    expect(
      finalCounterPlays(more.state, getLegalActions(more.state, "P1"), "P1")
        .size,
    ).toBe(0);
  });

  it("#417 (a tester's record 4fac1b21 move 46): when GAM's reset alone makes the counter, that invasion is taken (every other move pruned, the monster play too), and at the reset's prompt no is pruned", () => {
    const setUp = () => {
      const pos = position([LANDING, "EBP01-009", "EBP01-002"], 5, 7, 10);
      const { state, p1, p2 } = pos;
      // As in the record: the rank III Godzilla (2004) on top, so the rank III play is legal.
      p1.invadingMonsterZone = ["EBP01-001", "ESD01-002", "EBP01-008"].map(
        (n) => add(state, real(n), "P1"),
      );
      // Two GAMs, as in the record: the line (both resets' prompts and picks) is too long for
      // card rule 20's counter search, so only the reset line finds it.
      p1.zones[2] = [[add(state, real(GAM), "P1")]];
      p1.zones[8] = [[add(state, real(GAM), "P1")]];
      p1.discard = Array.from({ length: 10 }, () =>
        add(state, real("EBP01-002"), "P1"),
      );
      // Their rage 5: a threat the board can't counter until it's reset to 0.
      p2.rage = 5;
      return pos;
    };
    const { state, p1 } = setUp();
    expect(counters(state, "P1")).toBe(false);
    expect(
      counterPlays(state, getLegalActions(state, "P1"), "P1", true).size,
    ).toBe(0);
    const legal = getLegalActions(state, "P1");
    const v = wranglerV2Verdict(state, legal, "P1", WRANGLER);
    const invades = legal.filter(
      (a) => a.type === "invade" && ofCard(state, p1, a) === "EBP01-002",
    );
    expect(invades.length).toBeGreaterThan(0);
    for (const a of invades) expect(v.pruned?.has(a) ?? false).toBe(false);
    const monster = legal.filter((a) => a.type === "playMonster");
    expect(monster.length).toBeGreaterThan(0);
    for (const a of [...monster, ...legal.filter((a) => a.type === "pass")])
      expect(v.pruned?.has(a)).toBe(true);
    // `wranglerResetLine: false` (the control): nothing pruned for it.
    const off = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
      resetLine: false,
    });
    for (const a of monster) expect(off.pruned?.has(a) ?? false).toBe(false);

    // The prompts: at the first GAM, either answer still reaches the counter (the second GAM
    // follows), so v2.2 saves this reset; at the second, only yes makes it, so no is pruned.
    let s = advanceToDecision(applyAction(state, invades[0]!));
    const toConfirm = () => {
      for (let i = 0; i < 5 && s.pendingChoice?.kind !== "confirm"; i++) {
        const next = getLegalActions(s, "P1").find((a) => a.type === "choose");
        if (!next) break;
        s = advanceToDecision(applyAction(s, next));
      }
      expect(s.pendingChoice?.kind).toBe("confirm");
      const answers = getLegalActions(s, "P1");
      const pick = (id: string) =>
        answers.find((a) => a.type === "choose" && a.optionId === id)!;
      return {
        answers,
        yes: pick("yes"),
        no: pick("no"),
        v: wranglerV2Verdict(s, answers, "P1", WRANGLER),
      };
    };
    const first = toConfirm();
    expect(first.v.against.has(first.yes)).toBe(true);
    expect(first.v.pruned?.has(first.no) ?? false).toBe(false);
    s = advanceToDecision(applyAction(s, first.no));
    const second = toConfirm();
    expect(second.v.pruned?.has(second.no)).toBe(true);
  });

  it("#384 (a tester's record e09f7ade move 74): with their GAM up and nothing under it, a tag-out to Godzilla (2001) EBP03-004 (its rage can't be reduced from zone 4) goes before raging", () => {
    const judge = (opts: {
      under?: boolean;
      at?: ZoneNumber;
      tagOut?: boolean;
    }) => {
      const { state, p1, p2 } = position(
        ["EBP03-004", "EBP01-002"],
        opts.at ?? 3,
        4,
        15,
      );
      // Their GAM in zone 2; with a monster under it, its reset is spent.
      p2.zones[2] = [
        opts.under
          ? [add(state, real("EBP01-002"), "P2"), add(state, real(GAM), "P2")]
          : [add(state, real(GAM), "P2")],
      ];
      const legal = getLegalActions(state, "P1");
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        // #532's hold on Godzilla (2001) off: this test is #384's tag-out alone.
        hold2001: false,
        tagOut: opts.tagOut ?? true,
      });
      const tag = legal.filter(
        (a) => a.type === "playMonster" && ofCard(state, p1, a) === "EBP03-004",
      );
      expect(tag.length).toBeGreaterThan(0);
      return {
        tag: tag.map((a) => v.against.has(a)),
        rage: legal
          .filter((a) => a.type === "gainRage")
          .map((a) => v.against.has(a)),
      };
    };
    const on = judge({});
    for (const d of on.tag) expect(d).toBe(false);
    expect(on.rage.length).toBeGreaterThan(0);
    for (const d of on.rage) expect(d).toBe(true);
    // Their reset already spent (a monster under GAM): no tag-out rule.
    for (const d of judge({ under: true }).rage) expect(d).toBe(false);
    // In zone 2 the end-phase advance takes it only to zone 3, short of its awakening-4.
    for (const d of judge({ at: 2 }).rage) expect(d).toBe(false);
    // `wranglerTagOut: false` (the paired check's control).
    for (const d of judge({ tagOut: false }).rage) expect(d).toBe(false);
  });

  it("#428 (a tester's record 3e4c0913 move 30): with a King to protect and the rage short of 3, no burst over the rank I Godzilla (1954) EBP01-001 (its counter-phase mill is a rage)", () => {
    const judge = (rage: number, keepRankOne = true) => {
      const { state, p1 } = position([KING, "EBP01-002"], 5, 6, 9);
      p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
      p1.rage = rage;
      const legal = getLegalActions(state, "P1");
      const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
        keepRankOne,
      });
      const bursts = legal.filter((a) => a.type === "playMonster");
      expect(bursts.length).toBeGreaterThan(0);
      return bursts.map((a) => v.against.has(a));
    };
    for (const d of judge(0)) expect(d).toBe(true);
    // At 3 rage the King is covered: the burst may go.
    for (const d of judge(3)) expect(d).toBe(false);
    // `wranglerKeepRankOne: false` (the paired check's control).
    for (const d of judge(0, false)) expect(d).toBe(false);
  });

  it("v2.3: against Monster X, with fewer than 2 battle cards in hand, dig (Despair over passing)", () => {
    const { state, p1, p2 } = position([KING, DESPAIR], 3, 2);
    p2.invadingMonsterZone = [add(state, real("EBP04-032"), "P2")];
    const legal = getLegalActions(state, "P1");
    const despair = legal.filter(
      (a) => a.type === "activateStrategy" && ofCard(state, p1, a) === DESPAIR,
    );
    expect(despair.length).toBeGreaterThan(0);
    const dig = wranglerV2Verdict(state, legal, "P1", WRANGLER);
    for (const a of legal)
      if (a.type === "pass") expect(dig.against.has(a)).toBe(true);
    for (const a of despair) expect(dig.rescued.has(a)).toBe(true);
    // v2.2 (`v23: false`): one battle card is an answer; passing stays.
    const v22 = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
      v23: false,
    });
    for (const a of legal)
      if (a.type === "pass") expect(v22.against.has(a)).toBe(false);
  });

  /** A Biollante list for `theirs` (the opponent's public list): its monster deck is all it needs. */
  const BIOLLANTE = {
    monsterDeck: ["EBP02-024", "EBP02-025", "EBP02-027", "EBP02-029"].map(real),
    mainDeck: [],
  } as unknown as Decklist;
  const verdict = (state: GameState, legal: Action[], bio: boolean) =>
    // #532's safe zone off: this test is the Biollante rules alone.
    wranglerV2Verdict(state, legal, "P1", WRANGLER, BIOLLANTE, {
      bio: bio,
      safeZone: false,
    });

  it("wranglerBio: Biollante stays at rank I: no King play that makes the counter on its Rose Form", () => {
    const { state, p1, p2 } = position([], 3, 5);
    // Rank 1, so it can be played with their monster in zone 5 (8.2.1).
    p1.hand = [add(state, { ...real(KING), rank: 1 }, "P1")];
    p2.invadingMonsterZone = [add(state, real("EBP02-024"), "P2")];
    p1.rage = 10;
    const legal = getLegalActions(state, "P1");
    const kingAt1 = legal.filter(
      (a) =>
        a.type === "playBattle" &&
        ofCard(state, p1, a) === KING &&
        a.zone === 1,
    );
    expect(kingAt1.length).toBeGreaterThan(0);
    for (const a of kingAt1)
      expect(verdict(state, legal, true).against.has(a)).toBe(true);
    for (const a of kingAt1)
      expect(verdict(state, legal, false).against.has(a)).toBe(false);
  });

  it("wranglerBio: Kings spread, never next to each other, where one Godzilla vs. Megaguirus takes both", () => {
    const { state, p1, p2 } = position([], 3, 5);
    // The King in zone 1 first: cards are stored by id, so the rank 1 copy in hand goes last.
    p1.zones[1] = [[add(state, real(KING), "P1")]];
    p1.hand = [add(state, { ...real(KING), rank: 1 }, "P1")];
    p2.invadingMonsterZone = [add(state, real("EBP02-026"), "P2")];
    const legal = getLegalActions(state, "P1");
    const king = (zone: number) =>
      legal.filter(
        (a) =>
          a.type === "playBattle" &&
          ofCard(state, p1, a) === KING &&
          a.zone === zone,
      );
    expect(king(2).length).toBeGreaterThan(0);
    expect(king(8).length).toBeGreaterThan(0);
    for (const a of king(2))
      expect(verdict(state, legal, true).against.has(a)).toBe(true);
    for (const a of king(8))
      expect(verdict(state, legal, true).against.has(a)).toBe(false);
    for (const a of king(2))
      expect(verdict(state, legal, false).against.has(a)).toBe(false);
  });

  it("wranglerBio: no strategy played against its rank III EBP02-027 in zone 5 or beyond (awakening 6: counter-proof while you have one)", () => {
    const { state, p1, p2 } = position([DESPAIR], 3, 5);
    p2.invadingMonsterZone = [add(state, real("EBP02-027"), "P2")];
    p1.rage = 2;
    const legal = getLegalActions(state, "P1");
    const despair = legal.filter(
      (a) => a.type === "activateStrategy" && ofCard(state, p1, a) === DESPAIR,
    );
    expect(despair.length).toBeGreaterThan(0);
    for (const a of despair)
      expect(verdict(state, legal, true).against.has(a)).toBe(true);
    for (const a of despair)
      expect(verdict(state, legal, false).against.has(a)).toBe(false);
  });

  it("wranglerBioHard: the Rose Form counter and the strategy vs rank III EBP02-027 are prunes, the search's and a blunder's; the Kings spread stays an argument", () => {
    const hardVerdict = (state: GameState, legal: Action[], bioHard: boolean) =>
      wranglerV2Verdict(state, legal, "P1", WRANGLER, BIOLLANTE, {
        safeZone: false,
        bioHard: bioHard,
      }).pruned ?? new Set<Action>();
    // Rose Form: the King play that makes the counter is pruned.
    const rose = position([], 3, 5);
    rose.p1.hand = [add(rose.state, { ...real(KING), rank: 1 }, "P1")];
    rose.p2.invadingMonsterZone = [add(rose.state, real("EBP02-024"), "P2")];
    rose.p1.rage = 10;
    const roseLegal = getLegalActions(rose.state, "P1");
    const kingAt1 = roseLegal.filter(
      (a) =>
        a.type === "playBattle" &&
        ofCard(rose.state, rose.p1, a) === KING &&
        a.zone === 1,
    );
    expect(kingAt1.length).toBeGreaterThan(0);
    for (const a of kingAt1)
      expect(hardVerdict(rose.state, roseLegal, true).has(a)).toBe(true);
    // `wranglerBioHard: false` (the paired check's control): an argument only.
    for (const a of kingAt1)
      expect(hardVerdict(rose.state, roseLegal, false).has(a)).toBe(false);
    // Rank III EBP02-027 in zone 5 (an advance reaches 6): no strategy, nor in a blunder.
    const iii = position([DESPAIR], 3, 5);
    iii.p2.invadingMonsterZone = [add(iii.state, real("EBP02-027"), "P2")];
    iii.p1.rage = 2;
    const iiiLegal = getLegalActions(iii.state, "P1");
    const despair = iiiLegal.filter(
      (a) =>
        a.type === "activateStrategy" &&
        ofCard(iii.state, iii.p1, a) === DESPAIR,
    );
    expect(despair.length).toBeGreaterThan(0);
    for (const a of despair)
      expect(hardVerdict(iii.state, iiiLegal, true).has(a)).toBe(true);
    const blunder = (bioHard: number) =>
      blunderAllowed(
        iii.state,
        iiiLegal,
        "P1",
        // Card rule 22 (`targetCheck`) would also leave out a Despair with nothing to destroy;
        // off here, so only `wranglerBioHard` decides.
        {
          ...ISMCTS_DEFAULTS,
          cardRules: 1,
          targetCheck: 0,
          wranglerBioHard: bioHard,
        },
        WRANGLER,
      );
    for (const a of despair) expect(blunder(1).includes(a)).toBe(false);
    expect(despair.some((a) => blunder(0).includes(a))).toBe(true);
    // The Kings spread (another wranglerBio rule) isn't pruned.
    const spread = position([], 3, 5);
    spread.p1.zones[1] = [[add(spread.state, real(KING), "P1")]];
    spread.p1.hand = [add(spread.state, { ...real(KING), rank: 1 }, "P1")];
    spread.p2.invadingMonsterZone = [
      add(spread.state, real("EBP02-026"), "P2"),
    ];
    const spreadLegal = getLegalActions(spread.state, "P1");
    const pruned = hardVerdict(spread.state, spreadLegal, true);
    for (const a of spreadLegal)
      if (a.type === "playBattle") expect(pruned.has(a)).toBe(false);
  });

  it("wranglerBioHard: its prunes outrank the softer rules; with only a pruned move and a ruled-out pass left, the pass comes back (the check's record: Slithering Disaster vs Rose Form in zone 5)", () => {
    const push = {
      type: "activateStrategy",
      player: "P1",
      cardInstanceId: "c1",
      strategyZone: 1,
    } as Action;
    const pass = { type: "pass", player: "P1" } as Action;
    const play = {
      type: "playBattle",
      player: "P1",
      cardInstanceId: "c2",
      zone: 1,
    } as Action;
    const keyOf = (a: Action) => JSON.stringify(a);
    // Pass ruled out by another rule, the push pruned: pass comes back, the push is dead.
    const dead = new Set([keyOf(pass)]);
    expect(withPrunes([push, pass], new Set([push]), dead, keyOf)).toBe(pass);
    expect(dead.has(keyOf(push))).toBe(true);
    expect(dead.has(keyOf(pass))).toBe(false);
    // Another live move: nothing comes back, and the push is pruned.
    const dead2 = new Set([keyOf(pass)]);
    expect(withPrunes([push, pass, play], new Set([push]), dead2, keyOf)).toBe(
      undefined,
    );
    expect(dead2.has(keyOf(push))).toBe(true);
    expect(dead2.has(keyOf(pass))).toBe(true);
    // No pass at all (a choice): nothing is pruned.
    const dead3 = new Set<string>();
    withPrunes([push], new Set([push]), dead3, keyOf);
    expect(dead3.size).toBe(0);
  });

  it("Godzilla (1954) EBP01-004 isn't stacked with a King on the board", () => {
    const { state, p1 } = position([GODZILLA_1954_WIPE], 3, 2);
    // EBP01-004 is rank 3: stack it on a rank 3 top.
    p1.invadingMonsterZone = [add(state, real("EBP01-008"), "P1")];
    p1.zones[1] = [[add(state, real(KING), "P1")]];
    const legal = getLegalActions(state, "P1");
    const stacks = legal.filter(
      (a) =>
        a.type === "playMonster" && ofCard(state, p1, a) === GODZILLA_1954_WIPE,
    );
    expect(stacks.length).toBeGreaterThan(0);
    const { against } = wranglerV2Verdict(state, legal, "P1", WRANGLER);
    for (const a of stacks) expect(against.has(a)).toBe(true);
  });

  it("isn't on for a deck that isn't a Wrangler", () => {
    const { state } = position(["EBP01-002"], 3, 2);
    const starter = official("esd01-starter.txt");
    const v = wranglerV2Verdict(state, getLegalActions(state, "P1"), "P1", {
      monsterDeck: starter.monsterDeck,
      mainDeck: starter.mainDeck,
    });
    expect(v.against.size + v.rescued.size).toBe(0);
    void GAM;
  });
});
