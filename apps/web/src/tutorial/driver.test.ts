import { readFileSync } from "node:fs";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import {
  advanceToDecision,
  applyAction,
  getLegalActions,
  type Action,
  type GameState,
  type PlayerId,
  type ScriptMove,
  scriptStart,
  type TutorialScript,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import {
  allowedMoves,
  botToMove,
  currentStep,
  finished,
  playStep,
  startRun,
  type Starters,
} from "./driver";

const deck = (file: string) => {
  const d = parseDeckList(
    readFileSync(
      new URL(`../../../../packages/cards/data/decks/${file}`, import.meta.url),
      "utf8",
    ),
  ).decks[0];
  if (!d) throw new Error(file);
  return { monsterDeck: d.monsterDeck, mainDeck: d.mainDeck };
};
const STARTERS: Starters = {
  esd01: deck("esd01-starter.txt"),
  esd02: deck("esd02-starter.txt"),
};

/** A fixed game's first `n` decisions as a script (the first legal move each time). */
function generated(n: number): TutorialScript {
  const script: TutorialScript = {
    id: "fixture",
    title: "Fixture",
    seed: "tutorial-driver",
    player: "esd01",
    playerSeat: "P1",
    firstPlayer: "P1",
    steps: [],
  };
  let state = scriptStart(script, STARTERS);
  for (let i = 0; i < n && !state.result; i++) {
    const seat = (state.pendingChoice?.player ?? state.turnPlayer) as PlayerId;
    const action = getLegalActions(state, seat).find(
      (a) => a.type !== "concede" && a.type !== "manual",
    ) as Action;
    const move: ScriptMove = { type: action.type };
    if ("zone" in action) move.zone = action.zone;
    if ("strategyZone" in action) move.strategyZone = action.strategyZone;
    if (action.type === "choose") move.option = action.optionId;
    if ("cardInstanceId" in action) {
      const s = state as GameState;
      for (const p of s.players)
        for (const c of [...p.hand, ...p.discard])
          if (c.instanceId === action.cardInstanceId)
            move.card = s.cards[c.cardId]?.deckCardNumber as string;
    }
    script.steps.push({
      who: seat === "P1" ? "player" : "bot",
      move,
      coach: seat === "P1" ? `do step ${i + 1}` : `the bot did step ${i + 1}`,
    });
    state = advanceToDecision(applyAction(state, action));
  }
  return script;
}

describe("#624 PR 2: the tutorial driver", () => {
  it("on the player's step only the scripted move is allowed; a different move changes nothing", () => {
    let run = startRun(generated(20), STARTERS);
    while (currentStep(run)?.who !== "player") run = playStep(run);
    const allowed = allowedMoves(run);
    expect(allowed).toHaveLength(1);
    const other = getLegalActions(run.state, "P1").find(
      (a) => JSON.stringify(a) !== JSON.stringify(allowed[0]),
    );
    if (other) expect(playStep(run, other)).toBe(run);
    const next = playStep(run, allowed[0]);
    expect(next.index).toBe(run.index + 1);
    expect(next.caption).toBeNull();
  });

  it("the bot's steps allow the player nothing, play themselves, and leave their caption", () => {
    let run = startRun(generated(30), STARTERS);
    while (!botToMove(run) && !finished(run))
      run = playStep(run, allowedMoves(run)[0]);
    if (finished(run)) return;
    expect(allowedMoves(run)).toEqual([]);
    const step = currentStep(run);
    run = playStep(run);
    expect(run.caption).toBe(step?.coach);
  });

  it("the whole script plays to its end, the same game every time", () => {
    const script = generated(30);
    const play = () => {
      let run = startRun(script, STARTERS);
      while (!finished(run))
        run = botToMove(run)
          ? playStep(run)
          : playStep(run, allowedMoves(run)[0]);
      return run;
    };
    const a = play();
    const b = play();
    expect(a.index).toBe(script.steps.length);
    expect(JSON.stringify(a.state.players)).toBe(
      JSON.stringify(b.state.players),
    );
  });
});
