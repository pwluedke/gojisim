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
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import {
  constructedFutureDead,
  constructedFuturePassDead,
  constructedFuturePlays,
  worthIt,
} from "./cfPlay";
import { cfPlanDead } from "./cfPlan";

// The Engineered Future play rule (Nov 5, 2026): play it only for Mecha-King Ghidorah or a
// GAM whose own condition is met (8.2, M2: 8+ monster cards in the discard pile).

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

let nextId = 970000;
function add(state: GameState, number: string, owner: string): CardInstance {
  const card = real(number);
  state.cards = { ...state.cards, [card.id]: card };
  return { instanceId: `c${nextId++}`, cardId: card.id, owner };
}

/** P1's main phase, monster in zone 6, `crystals` Crystals in its zones, Engineered Future in hand. */
function base(discard: string[], crystals = 3, hand: string[] = []) {
  let state = advanceToDecision(
    startGame({
      seed: "cf-play",
      decks: [
        { id: "P1", ...official("esd01-starter.txt") },
        { id: "P2", ...official("esd02-starter.txt") },
      ],
    }),
  );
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
  const p1 = state.players[0] as PlayerState;
  const p2 = state.players[1] as PlayerState;
  p1.monsterPosition = 6;
  p2.monsterPosition = 8;
  p1.discard = discard.map((n) => add(state, n, "P1"));
  for (const zone of ([1, 2, 3] as const).slice(0, crystals))
    p1.zones[zone] = [[add(state, "EBP02-T03", "P1")]];
  const cf = add(state, "ESD05-005", "P1");
  p1.hand = [cf, ...hand.map((n) => add(state, n, "P1"))];
  const activate = getLegalActions(state, "P1").find(
    (a) => a.type === "activateStrategy" && a.cardInstanceId === cf.instanceId,
  ) as Action;
  return { state, activate };
}
const monsters = (n: number) => Array<string>(n).fill("EBP02-045");

describe("Engineered Future: the play rule (Hard rules layer)", () => {
  it("Mecha-King Ghidorah in the discard pile: the play is kept", () => {
    const { state, activate } = base(["EBP02-068", "EBP02-061"]);
    expect(constructedFuturePlays(state, activate)).toBe("EBP02-068");
    expect(constructedFutureDead(state, [activate], "P1").size).toBe(0);
  });

  it("#818 (`mechaKingEbp05`): Mecha-King Ghidorah EBP05-049 (rank 23, EBP02-068's play rule) is a target too", () => {
    const { state, activate } = base(["EBP05-049", "EBP02-061"]);
    expect(constructedFuturePlays(state, activate)).toBe("EBP05-049");
    expect(constructedFutureDead(state, [activate], "P1").size).toBe(0);
    expect(cfPlanDead(state, [activate], "P1").has(activate)).toBe(false);
    // Switch off: the old list, without it, so the play is dead.
    expect(
      constructedFutureDead(state, [activate], "P1", worthIt(false)).has(
        activate,
      ),
    ).toBe(true);
  });

  it("GAM with 8 monster cards in the discard pile (8.2, M2): the play is kept", () => {
    const { state, activate } = base(["EBP01-073", ...monsters(8)]);
    expect(constructedFuturePlays(state, activate)).toBe("EBP01-073");
    expect(constructedFutureDead(state, [activate], "P1").size).toBe(0);
  });

  it("GAM with only 7 monster cards can't be played: anything else it would play makes the play dead", () => {
    const { state, activate } = base([
      "EBP01-073",
      "EBP02-061",
      ...monsters(7),
    ]);
    expect(constructedFuturePlays(state, activate)).not.toBe("EBP01-073");
    expect(constructedFutureDead(state, [activate], "P1")).toEqual(
      new Set([activate]),
    );
  });

  it("nothing to play: the play is dead", () => {
    const { state, activate } = base(monsters(3));
    expect(constructedFuturePlays(state, activate)).toBeNull();
    expect(constructedFutureDead(state, [activate], "P1").size).toBe(1);
  });

  it("King Ghidorah (2024) (EBP01-074, rank 8; Gravity Beam's partner): the play is kept", () => {
    const { state, activate } = base(["EBP01-074", "EBP02-061"]);
    expect(constructedFuturePlays(state, activate)).toBe("EBP01-074");
    expect(constructedFutureDead(state, [activate], "P1").size).toBe(0);
  });

  it("The play rule's order follows rank: Mecha-King Ghidorah over King Ghidorah (2024) over GAM", () => {
    const all = base(["EBP01-073", "EBP01-074", "EBP02-068", ...monsters(8)]);
    expect(constructedFuturePlays(all.state, all.activate)).toBe("EBP02-068");
    const two = base(["EBP01-073", "EBP01-074", ...monsters(8)]);
    expect(constructedFuturePlays(two.state, two.activate)).toBe("EBP01-074");
  });

  it("KotM (EBP01-075) and M.O.G.U.E.R.A. (EBP02-067) are targets too", () => {
    for (const n of ["EBP01-075", "EBP02-067"]) {
      const { state, activate } = base([n]);
      expect(constructedFuturePlays(state, activate)).toBe(n);
      expect(constructedFutureDead(state, [activate], "P1").size).toBe(0);
    }
  });

  it("with a target to bring back, ending the main phase (pass) is dead", () => {
    const { state } = base(["EBP02-068"]);
    const legal = getLegalActions(state, "P1");
    const pass = legal.find((a) => a.type === "pass") as Action;
    expect(pass).toBeDefined();
    expect(constructedFuturePassDead(state, legal, "P1")).toEqual(
      new Set([pass]),
    );
  });

  it("with no target, pass stays (today's behavior)", () => {
    const { state } = base(["EBP02-061"]);
    expect(
      constructedFuturePassDead(state, getLegalActions(state, "P1"), "P1").size,
    ).toBe(0);
  });

  it("2 battle cards: pass stays until a third battle card from hand makes 3 destroyable, then it's dead", () => {
    const { state } = base(["EBP02-068"], 2, ["ESD01-008"]);
    expect(
      constructedFuturePassDead(state, getLegalActions(state, "P1"), "P1").size,
    ).toBe(0);
    const p1 = state.players[0] as PlayerState;
    const third = p1.hand.find(
      (c) => state.cards[c.cardId]?.deckCardNumber === "ESD01-008",
    )!;
    const play = getLegalActions(state, "P1").find(
      // Into the empty zone 3, so there are 3 battle card stacks.
      (a) =>
        a.type === "playBattle" &&
        a.cardInstanceId === third.instanceId &&
        a.zone === 3,
    ) as Action;
    expect(play).toBeDefined();
    let after = advanceToDecision(applyAction(state, play));
    while (after.pendingChoice) {
      const c = after.pendingChoice;
      after = advanceToDecision(
        applyAction(after, {
          type: "choose",
          player: c.player,
          choiceId: c.id,
          optionId: c.options[0]!.id,
        }),
      );
    }
    const legal = getLegalActions(after, "P1");
    expect(constructedFuturePassDead(after, legal, "P1").size).toBe(1);
  });
});
