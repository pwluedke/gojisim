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
  type PlayerSetup,
  type PlayerState,
  startGame,
  type GameRecord,
  getLegalActions,
  replayAll,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { decklistsOf, seededRng, botInput } from "./input";
import { decide } from "./ismcts";
import { deadKeys, isDeadAction } from "./prune";

function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(`../../cards/data/decks/${file}`, import.meta.url);
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}
const DECKS: [PlayerSetup, PlayerSetup] = [
  { id: "P1", ...official("esd01-starter.txt") },
  { id: "P2", ...official("esd02-starter.txt") },
];
const real = (number: string): Card =>
  getAllCards().find(
    (c) => c.cardNumber === number && c.parentId === null,
  ) as Card;

let nextId = 950000;
function add(state: GameState, number: string, owner: string): CardInstance {
  const card = real(number);
  state.cards = { ...state.cards, [card.id]: card };
  return { instanceId: `c${nextId++}`, cardId: card.id, owner };
}

/** P1's main phase play timing, its monster in zone 6 (strategy cards up to rank 6). */
function base(): { state: GameState; p1: PlayerState; p2: PlayerState } {
  let state = advanceToDecision(startGame({ seed: "prune", decks: DECKS }));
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
  const [p1, p2] = state.players;
  p1.monsterPosition = 6;
  // The hand goes to the discard pile, so every card stays accounted for (the bot's decklists).
  p1.discard.push(...p1.hand);
  p1.hand = [];
  p2.rage = 0;
  return { state, p1, p2 };
}

const activate = (p1: PlayerState, card: CardInstance): Action => ({
  type: "activateStrategy",
  player: p1.id,
  cardInstanceId: card.instanceId,
  strategyZone: 1,
});

describe("dead-card pruning (M13a), from the engine's result", () => {
  it("Scale Attack (EBP01-061) with the opponent at 4 rage does nothing: dead; at 5 it reduces their rage: live", () => {
    const { state, p1, p2 } = base();
    const card = add(state, "EBP01-061", p1.id);
    p1.hand.push(card);
    p2.rage = 4;
    expect(isDeadAction(state, activate(p1, card), p1.id)).toBe(true);
    p2.rage = 5;
    expect(isDeadAction(state, activate(p1, card), p1.id)).toBe(false);
  });

  it("Godzilla vs. Destoroyah (EBP01-062): dead when the counter is made without it; live when it makes the counter", () => {
    const { state, p1 } = base();
    const card = add(state, "EBP01-062", p1.id);
    p1.hand.push(card);
    // A [destoroyah] battle card in zone 2 turns the +10,000 on.
    p1.zones[2].push([add(state, "EBP01-049", p1.id)]);
    // Two more battle cards: the counter is made without the +10,000 (7.4.3).
    p1.zones[3].push([add(state, "ESD02-010", p1.id)]);
    p1.zones[4].push([add(state, "ESD02-010", p1.id)]);
    expect(isDeadAction(state, activate(p1, card), p1.id)).toBe(true);
    // Without the extra battle cards the counter isn't made, and the +10,000 can change that.
    p1.zones[3] = [];
    p1.zones[4] = [];
    expect(isDeadAction(state, activate(p1, card), p1.id)).toBe(false);
  });

  it("#194: Godzilla and its son on Monster Island (EBP01-080) protects nothing with no rank 5 or lower battle card in zones 1-5: dead; with one there: live", () => {
    const { state, p1 } = base();
    for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p1.zones[z] = [];
    const card = add(state, "EBP01-080", p1.id);
    p1.hand.push(card);
    // Nothing in zones 1-5 (BFW182's game, decision 33).
    expect(isDeadAction(state, activate(p1, card), p1.id)).toBe(true);
    // A rank 7 battle card in zone 3, or a rank 2 in zone 8: still nothing it covers.
    p1.zones[3].push([add(state, "ESD01-012", p1.id)]);
    p1.zones[8].push([add(state, "ESD01-008", p1.id)]);
    expect(isDeadAction(state, activate(p1, card), p1.id)).toBe(true);
    // Mothra (Imago) (1992), rank 5, in zone 2: protected now (5.12), so it's playable.
    p1.zones[2].push([add(state, "ESD02-010", p1.id)]);
    expect(isDeadAction(state, activate(p1, card), p1.id)).toBe(false);
  });

  it("battle cards, monster plays and passes are never dead; with only dead actions, none is pruned", () => {
    const { state, p1, p2 } = base();
    const card = add(state, "EBP01-061", p1.id);
    p1.hand.push(card);
    p2.rage = 4;
    const pass: Action = { type: "pass", player: p1.id };
    expect(isDeadAction(state, pass, p1.id)).toBe(false);
    const key = (a: Action) => JSON.stringify(a);
    expect([
      ...deadKeys(state, [activate(p1, card), pass], p1.id, key),
    ]).toEqual([key(activate(p1, card))]);
    expect(deadKeys(state, [activate(p1, card)], p1.id, key).size).toBe(0);
  });
});

describe("the search with pruning on (Medium and up)", () => {
  it("never picks a dead activation while passing is possible", () => {
    const { state, p1, p2 } = base();
    // Scale Attack replaces a deck card, so the decklist the bot knows still adds up.
    const out = p1.deck.pop() as CardInstance;
    const card = add(state, "EBP01-061", p1.id);
    p1.hand.push(card);
    p2.rage = 4;
    const main = [...DECKS[0].mainDeck];
    main.splice(
      main.findIndex((c) => c.id === out.cardId),
      1,
      real("EBP01-061"),
    );
    const lists = decklistsOf([{ ...DECKS[0], mainDeck: main }, DECKS[1]]);
    for (let i = 0; i < 8; i++) {
      const decision = decide(
        botInput(state, p1.id, lists, seededRng(`prune-${i}`), {
          iterations: 60,
          maxMs: 1e9,
          prune: 1,
        }),
      );
      expect(decision.search?.dead.size).toBeGreaterThan(0);
      expect(decision.action.type).not.toBe("activateStrategy");
    }
  });
});

describe("#130, #131: tester positions (Tuscancow)", () => {
  const position = (name: string) => {
    const p = JSON.parse(
      readFileSync(
        new URL(`../../../tools/bots/positions/${name}.json`, import.meta.url),
        "utf8",
      ),
    ) as { record: GameRecord };
    const state = replayAll(p.record).at(-1) as GameState;
    const player = state.pendingChoice?.player ?? state.turnPlayer;
    return { state, player, legal: getLegalActions(state, player) };
  };

  it("#130 12.6.2: Battra (Larva)'s Evolution offering only Battra (Larva) copies: a copy is dead, declining isn't", () => {
    const { state, player, legal } = position("battra-larva-evolves-to-copy");
    expect(state.pendingChoice?.rule).toBe("12.6.2");
    const picks = legal.filter((a) => a.type === "choose");
    const done = picks.find(
      (a) => a.type === "choose" && a.optionId === "done",
    ) as Action;
    expect(done).toBeDefined();
    expect(isDeadAction(state, done, player)).toBe(false);
    const copies = picks.filter((a) => a !== done);
    expect(copies.length).toBeGreaterThan(0);
    for (const a of copies) expect(isDeadAction(state, a, player)).toBe(true);
  });

  it("#131: Super-X (ESD02-009) in zone 8 before invading to zone 4 is dead; invading isn't, and after it Super-X isn't", () => {
    const { state, player, legal } = position("super-x-after-invade");
    const hand = state.players.find((p) => p.id === player)?.hand ?? [];
    const superX = legal.find(
      (a) =>
        a.type === "playBattle" &&
        a.zone === 8 &&
        state.cards[
          hand.find((c) => c.instanceId === a.cardInstanceId)?.cardId ?? -1
        ]?.deckCardNumber === "ESD02-009",
    ) as Extract<Action, { type: "playBattle" }>;
    expect(superX).toBeDefined();
    expect(isDeadAction(state, superX, player)).toBe(true);
    const invade = legal.find(
      (a) => a.type === "invade" && a.cardInstanceId !== superX.cardInstanceId,
    ) as Action;
    expect(isDeadAction(state, invade, player)).toBe(false);
    // After the invade (8.6) its [enter] rage loss applies (awakening 4): playable now.
    const after = advanceToDecision(applyAction(state, invade));
    const again = getLegalActions(after, player).find(
      (a) =>
        a.type === "playBattle" &&
        a.cardInstanceId === superX.cardInstanceId &&
        a.zone === 8,
    ) as Action;
    expect(isDeadAction(after, again, player)).toBe(false);
  });
});
