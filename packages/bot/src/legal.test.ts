import { readFileSync } from "node:fs";
import type { Card } from "@gojisim/cards";
import { getAllCards } from "@gojisim/cards/test-decks";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type GameState,
  getLegalActions as engineLegalActions,
  type PlayerSetup,
  type PlayerState,
  startGame,
  type ZoneNumber,
} from "@gojisim/engine";
import { afterEach, describe, expect, it } from "vitest";
import { randomBot, weightedBot } from "./baseline";
import { cardRulesDead, winsNow } from "./cardRules";
import { difficultySettings } from "./difficulty";
import { greedyBot } from "./greedy";
import { botInput, seededRng } from "./input";
import { decide } from "./ismcts";
import { add as addW, position, WRANGLER } from "./testkit/wrangler";
import type { Decklist } from "./types";
import { wranglerV2Verdict } from "./wranglerPlanV2";
import {
  GODZILLA_LANDING,
  getLegalActions,
  setLandingAllowed,
  setLandingBan,
  withoutLandingPay,
} from "./legal";

/**
 * #819, Paul's order (Dec 23): the bot never pays an invasion with Godzilla Landing EBP01-030
 * (8.6.1), except to win the game now (Paul, 14:32). Made-up boards: a starter game with P1's
 * monster in zone 7 (no win) or 8, where invading their empty zone 8 wins (5.13.1.1.2).
 */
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
/** Both players' lists, for the search's determinizations. */
const ESD01 = official("esd01-starter.txt");
const DECKS = {
  P1: {
    ...ESD01,
    mainDeck: [...ESD01.mainDeck, ...Array(4).fill(real(GODZILLA_LANDING))],
  },
  P2: official("esd02-starter.txt"),
} as unknown as Record<string, Decklist>;

/** P1's main phase with `hand`, its monster in `at`, both players' zones empty. */
function board(hand: string[], at: ZoneNumber = 8) {
  const decks: [PlayerSetup, PlayerSetup] = [
    { id: "P1", ...(DECKS["P1"] as unknown as Omit<PlayerSetup, "id">) },
    { id: "P2", ...(DECKS["P2"] as unknown as Omit<PlayerSetup, "id">) },
  ];
  let state = advanceToDecision(startGame({ seed: "no-landing", decks }));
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
  p1.monsterPosition = at;
  // The hand from P1's own cards (hand back into the deck first), so the decklist adds up.
  p1.deck = [...p1.hand, ...p1.deck];
  p1.hand = hand.map((n) => {
    const i = p1.deck.findIndex(
      (c) => state.cards[c.cardId]?.deckCardNumber === n,
    );
    if (i < 0) throw new Error(`no ${n} in the deck`);
    return p1.deck.splice(i, 1)[0]!;
  });
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    p1.zones[z] = [];
    p2.zones[z] = [];
  }
  p2.monsterPosition = 2;
  return { state, p1 };
}

const landingPays = (state: GameState, p1: PlayerState, a: Action) =>
  a.type === "invade" &&
  state.cards[
    p1.hand.find((c) => c.instanceId === a.cardInstanceId)?.cardId ?? -1
  ]?.baseCardNumber === GODZILLA_LANDING;

afterEach(() => {
  setLandingBan(true);
  setLandingAllowed([]);
});

describe("#819 (Paul's order, `noLandingPay`): no invasion paid with Godzilla Landing (8.6.1)", () => {
  it("the bot's move list drops the Landing-paid invasion; the engine still offers it; off brings it back", () => {
    // Zone 7: the invasion doesn't win.
    const { state, p1 } = board([GODZILLA_LANDING, "ESD01-008"], 7);
    const all = engineLegalActions(state, "P1");
    const landing = all.filter((a) => landingPays(state, p1, a));
    expect(landing.length).toBe(1);
    expect(winsNow(state, landing[0]!, "P1")).toBe(false);
    const bot = getLegalActions(state, "P1");
    expect(bot.some((a) => landingPays(state, p1, a))).toBe(false);
    expect(bot.some((a) => a.type === "invade")).toBe(true);
    expect(withoutLandingPay(state, all, false)).toHaveLength(all.length);
    setLandingBan(false);
    expect(getLegalActions(state, "P1")).toHaveLength(all.length);
  });

  it("`landingOwnSeat` (a): the bot's own moves stay filtered: after its own decision its list has no Landing-paid invasion, and the explicit filter (`botInput`'s) drops it whatever seat is set", () => {
    const { state, p1 } = board([GODZILLA_LANDING, "ESD01-008"], 7);
    const a = decide(
      botInput(state, "P1", DECKS, seededRng("own"), {
        ...difficultySettings(100),
        iterations: 200,
      }),
    ).action;
    expect(landingPays(state, p1, a)).toBe(false);
    expect(
      getLegalActions(state, "P1").some((x) => landingPays(state, p1, x)),
    ).toBe(false);
    setLandingBan(true, "P2");
    expect(
      withoutLandingPay(state, engineLegalActions(state, "P1")).some((x) =>
        landingPays(state, p1, x),
      ),
    ).toBe(false);
  });

  it("`landingOwnSeat` (b): the search still lets the opponent pay with Landing: after a P2 decision, P1's list in the search keeps the Landing-paid invasion; switch off, it doesn't", () => {
    const { state, p1 } = board([GODZILLA_LANDING, "ESD01-008"], 7);
    const s2 = { ...state, turnPlayer: "P2" as const };
    const asP2 = (extra: Record<string, number>) =>
      decide(
        botInput(s2, "P2", DECKS, seededRng("seat"), {
          ...difficultySettings(20),
          iterations: 20,
          ...extra,
        }),
      );
    asP2({});
    expect(
      getLegalActions(state, "P1").some((a) => landingPays(state, p1, a)),
    ).toBe(true);
    asP2({ landingOwnSeat: 0 });
    expect(
      getLegalActions(state, "P1").some((a) => landingPays(state, p1, a)),
    ).toBe(false);
  });

  it("Paul's exception (14:32): a Landing-paid invasion that wins the game now stays; the same board without the win doesn't", () => {
    const pick = (s: GameState) =>
      decide(
        botInput(s, "P1", DECKS, seededRng("win"), {
          ...difficultySettings(100),
          iterations: 200,
        }),
      ).action;
    const win = board([GODZILLA_LANDING], 8);
    const winning = engineLegalActions(win.state, "P1").find((a) =>
      landingPays(win.state, win.p1, a),
    )!;
    expect(winsNow(win.state, winning, "P1")).toBe(true);
    // The guarantee comes from the real state, in `botInput`; the search's own list keeps it
    // only for that decision.
    const input = botInput(win.state, "P1", DECKS, seededRng("w"), {});
    expect(input.landingWins).toEqual([winning]);
    expect(input.legalActions).toContainEqual(winning);
    expect(getLegalActions(win.state, "P1")).not.toContainEqual(winning);
    expect(pick(win.state)).toEqual(winning);
    // Without the real-state guarantee (an input built from a view alone), it's filtered too.
    const { landingWins: _sure, ...fromView } = botInput(
      win.state,
      "P1",
      DECKS,
      seededRng("v"),
      { ...difficultySettings(100), iterations: 200 },
    );
    const viewOnly = decide({
      ...fromView,
      legalActions: engineLegalActions(win.state, "P1"),
    }).action;
    expect(landingPays(win.state, win.p1, viewOnly)).toBe(false);
    // Their battle card in zone 8 blocks the win: no invasion with Landing.
    const blocked = board([GODZILLA_LANDING], 8);
    const p2 = blocked.state.players[1] as PlayerState;
    const at = p2.deck.findIndex(
      (c) => blocked.state.cards[c.cardId]?.type === "Battle",
    );
    p2.zones[8] = [[p2.deck.splice(at, 1)[0]!]];
    const blockedInput = botInput(
      blocked.state,
      "P1",
      DECKS,
      seededRng("b"),
      {},
    );
    expect(blockedInput.landingWins).toEqual([]);
    expect(
      blockedInput.legalActions.some((a) =>
        landingPays(blocked.state, blocked.p1, a),
      ),
    ).toBe(false);
    expect(pick(blocked.state).type).not.toBe("invade");
  });

  // Every level: Easy (20), Medium (55), Hard (90) and Level 100, few searches for speed.
  for (const level of [20, 55, 90, 100]) {
    it(`level ${level}: with Landing the only payment it doesn't invade (no win); with another card, that card pays`, () => {
      const settings = { ...difficultySettings(level), iterations: 200 };
      const only = board([GODZILLA_LANDING], 7);
      const pick = (s: GameState) =>
        decide(botInput(s, "P1", DECKS, seededRng(`l-${level}`), settings))
          .action;
      const a = pick(only.state);
      expect(a.type).not.toBe("invade");
      const both = board([GODZILLA_LANDING, "ESD01-008"], 7);
      const b = pick(both.state);
      expect(landingPays(both.state, both.p1, b)).toBe(false);
      // From Hard up, a winning invasion (zone 8) is taken; either card may pay for a win.
      if (level >= 90)
        expect(pick(board([GODZILLA_LANDING, "ESD01-008"], 8).state).type).toBe(
          "invade",
        );
    });
  }

  it("the greedy, random and weighted bots never pay with Landing either", () => {
    const { state, p1 } = board([GODZILLA_LANDING, "ESD01-008"], 7);
    for (const bot of [greedyBot, randomBot, weightedBot])
      for (let i = 0; i < 20; i++) {
        const input = botInput(state, "P1", DECKS, seededRng(`b-${i}`), {});
        // A caller's own list, Landing included: the bot filters it itself.
        const a = bot.chooseAction({
          ...input,
          legalActions: engineLegalActions(state, "P1"),
        });
        expect(landingPays(state, p1, a)).toBe(false);
      }
  });

  it("decide() filters a caller's own list that still has the Landing invasion", () => {
    const { state, p1 } = board([GODZILLA_LANDING], 7);
    const input = botInput(state, "P1", DECKS, seededRng("c"), {
      ...difficultySettings(100),
      iterations: 200,
    });
    const a = decide({
      ...input,
      legalActions: engineLegalActions(state, "P1"),
    }).action;
    expect(landingPays(state, p1, a)).toBe(false);
  });
  it("R-120 (Paul's game dc165dea, move 16): the Level 100 Wrangler at turn 6 with Landing and four other payments; the Landing invasion is out of every list the bot reads", () => {
    // The bot's side as in the record (public Wrangler cards): monster EBP01-001 in zone 3 at 1
    // rage, no battle cards on the board, their monster in zone 4; the opponent is a starter.
    const { state, p1 } = position(
      [GODZILLA_LANDING, "ESC01-004", "EBP02-018", "EBP01-009", "ESD01-006"],
      3,
      4,
      6,
    );
    p1.invadingMonsterZone = [addW(state, real("EBP01-001"), "P1")];
    p1.rage = 1;
    const all = engineLegalActions(state, "P1");
    const landing = all.filter((a) => landingPays(state, p1, a));
    expect(landing).toHaveLength(1);
    expect(winsNow(state, landing[0]!, "P1")).toBe(false);
    const bot = getLegalActions(state, "P1");
    expect(bot.some((a) => landingPays(state, p1, a))).toBe(false);
    // The other four payments stay.
    expect(bot.filter((a) => a.type === "invade")).toHaveLength(4);
    // Neither the card rules nor the Wrangler plan can bring it back: they only read this list.
    const dead = cardRulesDead(state, bot, "P1", WRANGLER);
    const verdict = wranglerV2Verdict(state, bot, "P1", WRANGLER);
    for (const a of [...verdict.rescued, ...bot.filter((x) => !dead.has(x))])
      expect(landingPays(state, p1, a)).toBe(false);
  });
});
