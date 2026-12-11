import { readdirSync, readFileSync } from "node:fs";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import { describe, expect, it } from "vitest";
import {
  advanceToDecision,
  applyAction,
  getLegalActions,
  type Action,
  type GameState,
  type PlayerId,
  playScript,
  resolveStep,
  ScriptError,
  scriptStart,
  type ScriptMove,
  type ScriptStep,
  type TutorialScript,
} from "../src";

const data = new URL("../../cards/data/", import.meta.url);
const starter = (file: string) => {
  const deck = parseDeckList(
    readFileSync(new URL(`decks/${file}`, data), "utf8"),
  ).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
};
const STARTERS = {
  esd01: starter("esd01-starter.txt"),
  esd02: starter("esd02-starter.txt"),
};

/** The move a legal action is, as a script names it (type, card number, zone, option). */
function asMove(state: GameState, action: Action): ScriptMove {
  const move: ScriptMove = { type: action.type };
  if (action.type === "choose") {
    const option = state.pendingChoice?.options.find(
      (o) => o.id === action.optionId,
    );
    if (option?.cardId !== null && option?.cardId !== undefined)
      move.card = state.cards[option.cardId]?.deckCardNumber as string;
    else move.option = action.optionId;
    return move;
  }
  if ("cardInstanceId" in action) {
    for (const p of state.players)
      for (const c of [
        ...p.hand,
        ...p.discard,
        ...p.invadingMonsterZone,
        ...Object.values(p.zones).flat(2),
      ])
        if (c.instanceId === action.cardInstanceId)
          move.card = state.cards[c.cardId]?.deckCardNumber as string;
  }
  if ("zone" in action) move.zone = action.zone;
  if (action.type === "playBattle") move.onTop = action.onTop === true;
  if ("strategyZone" in action) move.strategyZone = action.strategyZone;
  return move;
}

describe("#624: tutorial scripts", () => {
  it("every script in packages/cards/data/tutorial plays from setup to the player's win (an engine change that breaks a step fails here)", () => {
    const files = readdirSync(new URL("tutorial/", data)).filter((f) =>
      f.endsWith(".json"),
    );
    for (const file of files) {
      const script = JSON.parse(
        readFileSync(new URL(`tutorial/${file}`, data), "utf8"),
      ) as TutorialScript;
      expect(script.ends, file).toBe("win");
      const states = playScript(script, STARTERS);
      expect(states.at(-1)?.result?.winner, file).toBe(script.playerSeat);
      // Every step teaches a rule and has the coach's words.
      for (const step of script.steps) {
        expect(step.coach.trim().length, file).toBeGreaterThan(0);
      }
    }
  });

  /** A fixed game's first `n` decisions (the first legal move each time), as a script. */
  function generated(n: number, player: "esd01" | "esd02" = "esd01") {
    const script: TutorialScript = {
      id: "fixture",
      title: "Fixture",
      seed: "tutorial-fixture",
      player,
      playerSeat: "P1",
      firstPlayer: "P1",
      steps: [],
    };
    let state = scriptStart(script, STARTERS);
    expect(state.firstPlayer).toBe("P1");
    for (let i = 0; i < n && !state.result; i++) {
      const seat = (state.pendingChoice?.player ??
        state.turnPlayer) as PlayerId;
      const action = getLegalActions(state, seat).find(
        (a) => a.type !== "concede" && a.type !== "manual",
      ) as Action;
      script.steps.push({
        who: seat === script.playerSeat ? "player" : "bot",
        move: asMove(state, action),
        coach: `step ${i + 1}`,
      });
      state = advanceToDecision(applyAction(state, action));
    }
    return { script, end: state };
  }

  it("6.3.1.4: the script's first player goes first, whichever seat the player has", () => {
    for (const firstPlayer of ["P1", "P2"] as const) {
      const state = scriptStart(
        {
          id: "x",
          title: "x",
          seed: "tutorial-first",
          player: "esd02",
          playerSeat: "P2",
          firstPlayer,
          steps: [],
        },
        STARTERS,
      );
      expect(state.firstPlayer).toBe(firstPlayer);
    }
  });

  it("a script's steps, named by type, card and zone, play back to the same game", () => {
    const { script, end } = generated(40);
    expect(script.steps.length).toBeGreaterThan(10);
    const states = playScript(script, STARTERS);
    const last = states.at(-1) as GameState;
    expect(last.turn).toBe(end.turn);
    expect(last.step).toBe(end.step);
    expect(JSON.stringify(last.players)).toBe(JSON.stringify(end.players));
  });

  it("a step that is no longer legal, or is the other seat's, fails with its step number", () => {
    const { script } = generated(6);
    const broken: TutorialScript = {
      ...script,
      steps: [
        ...script.steps.slice(0, 2),
        {
          ...(script.steps[2] as ScriptStep),
          move: { type: "playBattle", card: "NOT-A-CARD", zone: 3 },
        },
      ],
    };
    expect(() => playScript(broken, STARTERS)).toThrow(ScriptError);
    expect(() => playScript(broken, STARTERS)).toThrow(
      /^Step 3: no legal move/,
    );
    const start = scriptStart(script, STARTERS);
    const wrongSeat: ScriptStep = {
      ...(script.steps[0] as ScriptStep),
      who: script.steps[0]?.who === "player" ? "bot" : "player",
    };
    expect(() => resolveStep(start, script, wrongSeat, 0)).toThrow(
      /^Step 1: it's P\d's decision/,
    );
  });

  it("a script that ends in a win must reach it", () => {
    const { script } = generated(8);
    expect(() => playScript({ ...script, ends: "win" }, STARTERS)).toThrow(
      /without the player's win/,
    );
  });
});
