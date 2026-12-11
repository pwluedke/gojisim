/**
 * #624 PR 2: the tutorial screen (`/tutorial`), built on the `/play` board. The player picks a
 * starter; the bot plays the other. A coach panel says what to do and why, the card or zone is
 * highlighted, and only the scripted move is accepted. The bot's moves play themselves after a
 * short pause, each with a one-line caption. Restart and Exit are always there. No record is
 * stored, and nothing reaches My games or stats.
 */
import type { TutorialScript } from "@gojisim/engine";
import esd01Starter from "@gojisim/cards/data/decks/esd01-starter.txt?raw";
import esd02Starter from "@gojisim/cards/data/decks/esd02-starter.txt?raw";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import { useEffect, useMemo, useState } from "react";
import { actionLabel, choiceHeading, choiceSource } from "../game/labels";
import styles from "../play/Board.module.css";
import { BoardView } from "../play/BoardView";
import { ChoiceModal } from "../play/ChoiceModal";
import { boardModel } from "../play/model";
import {
  allowedMoves,
  botToMove,
  currentStep,
  finished,
  playStep,
  type Starters,
  startRun,
  type TutorialRun,
} from "./driver";

/** Every script in `packages/cards/data/tutorial/` (#624 PR 3 adds them), by id. */
const SCRIPTS = Object.values(
  import.meta.glob<TutorialScript>(
    "../../../../packages/cards/data/tutorial/*.json",
    { eager: true, import: "default" },
  ),
);

const starter = (text: string) => {
  const deck = parseDeckList(text).decks[0];
  if (!deck) throw new Error("starter deck");
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
};
const STARTERS: Starters = {
  esd01: starter(esd01Starter),
  esd02: starter(esd02Starter),
};

/** How long a bot step waits, so the player can follow it. */
const BOT_PAUSE_MS = 1100;

export function TutorialScreen() {
  const [run, setRun] = useState<TutorialRun | null>(null);

  // The bot's steps play themselves, one at a time.
  useEffect(() => {
    if (!run || !botToMove(run)) return;
    const timer = setTimeout(
      () => setRun((r) => (r ? playStep(r) : r)),
      BOT_PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [run]);

  const allowed = useMemo(() => (run ? allowedMoves(run) : []), [run]);

  if (!run)
    return (
      <div className="gojisim">
        <div className={styles.panel} data-testid="tutorial-pick">
          <h1>Learn to play</h1>
          <p>
            Pick a starter deck. You play it against the bot, which plays the
            other one, and the coach shows you each move.
          </p>
          {SCRIPTS.length === 0 && <p>The tutorial games are on their way.</p>}
          {SCRIPTS.map((script) => (
            <button
              key={script.id}
              type="button"
              className={styles.button}
              data-testid={`tutorial-start-${script.id}`}
              onClick={() => setRun(startRun(script, STARTERS))}
            >
              {script.title}
            </button>
          ))}
          <p>
            <a href="/">Back to the menu</a>
          </p>
        </div>
      </div>
    );

  const state = run.state;
  const seat = run.script.playerSeat;
  const step = currentStep(run);
  const done = finished(run);
  const model = boardModel(state, seat as Parameters<typeof boardModel>[1]);
  const name = (id: string) => (id === seat ? "You" : "Bot");
  const take = (action: Parameters<typeof playStep>[1]) =>
    setRun((r) => (r ? playStep(r, action) : r));
  const highlight = new Set<string>();
  if (step?.who === "player" && step.highlight?.zone !== undefined)
    highlight.add(`${seat}|zone${step.highlight.zone}`);

  const coach = (
    <div className={styles.panel} data-testid="tutorial-coach">
      <h2>Coach</h2>
      {run.caption && <p data-testid="tutorial-caption">Bot: {run.caption}</p>}
      {done ? (
        <p data-testid="tutorial-done">
          You won! That's a whole game of GojiSim. Play a normal game against
          the bot with the same decks from the menu.
        </p>
      ) : step?.who === "player" ? (
        <p data-testid="tutorial-text">{step.coach}</p>
      ) : (
        <p>The bot is thinking…</p>
      )}
      <button
        type="button"
        className={styles.button}
        onClick={() => setRun(startRun(run.script, STARTERS))}
      >
        Restart
      </button>{" "}
      <a href="/">Exit</a>
    </div>
  );

  const playerChoice =
    state.pendingChoice &&
    state.pendingChoice.player === seat &&
    step?.who === "player";

  return (
    <BoardView
      model={model}
      prompt={coach}
      actions={allowed}
      locked={allowed.length === 0}
      onAction={take}
      labelOf={(action) => actionLabel(state, action)}
      highlight={highlight}
      name={name}
      beside={
        playerChoice ? (
          <ChoiceModal
            key={state.pendingChoice?.id}
            state={state}
            heading={choiceHeading(state, name)}
            source={choiceSource(state)}
            actions={allowed}
            manualCards={[]}
            onAction={take}
            labelOf={(action) => actionLabel(state, action)}
            model={model}
          />
        ) : null
      }
    />
  );
}
