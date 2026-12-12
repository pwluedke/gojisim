/**
 * #624 PR 2: the tutorial screen (`/tutorial`), built on the `/play` board. The player picks a
 * starter; the bot plays the other. A coach panel says what to do and why, the card or zone is
 * highlighted, and only the scripted move is accepted. The bot's moves play themselves after a
 * short pause, each with a one-line caption. Restart and Exit are always there. No record is
 * stored, and nothing reaches My games or stats. #624 PR 4: Report bug, signed in only, sends the
 * game so far marked as a tutorial game (`tutorialRecord`); signed out it asks to sign in.
 */
import type { CommunityPost, TutorialScript } from "@gojisim/engine";
import esd01Starter from "@gojisim/cards/data/decks/esd01-starter.txt?raw";
import esd02Starter from "@gojisim/cards/data/decks/esd02-starter.txt?raw";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import { useEffect, useMemo, useState } from "react";
import { fetchMe } from "../account";
import { actionLabel, choiceHeading, choiceSource } from "../game/labels";
import styles from "../play/Board.module.css";
import { BoardView } from "../play/BoardView";
import { ChoiceModal } from "../play/ChoiceModal";
import { boardModel } from "../play/model";
import { ReportModal } from "../play/ReportModal";
import { useSettings } from "../play/settings";
import {
  allowedMoves,
  botToMove,
  currentStep,
  finished,
  playStep,
  type Starters,
  startRun,
  tutorialRecord,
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
  // Report bug: signed in only (no anonymous posts); the bot waits while it's open.
  const [signedIn, setSignedIn] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [settings, changeSettings] = useSettings();
  useEffect(() => {
    void fetchMe().then((me) => setSignedIn(me !== null));
  }, []);

  // The bot's steps play themselves, one at a time.
  useEffect(() => {
    if (!run || reporting || !botToMove(run)) return;
    const timer = setTimeout(
      () => setRun((r) => (r ? playStep(r) : r)),
      BOT_PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [run, reporting]);

  const sendReport = async (
    reporter: string,
    text: string,
    community: CommunityPost,
  ) => {
    if (!run) return;
    setReporting(false);
    changeSettings({ reporterName: reporter });
    const record = tutorialRecord(run, STARTERS, {
      actionIndex: run.actions.length,
      when: `Tutorial step ${run.index + 1}`,
      text,
      reporter,
      at: new Date().toISOString(),
      // The reporter's choice for the community's #bugs, as in /play; the post says "[tutorial]".
      community,
    });
    setNote("Sending…");
    try {
      const res = await fetch("/api/games", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(record),
      });
      setNote(res.ok ? "Thanks, sent." : "Couldn't send. Try again later.");
    } catch {
      setNote("Couldn't send. Try again later.");
    }
  };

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
  const pass = allowed.find((a) => a.type === "pass");
  const highlight = new Set<string>();
  if (step?.who === "player" && step.highlight?.zone !== undefined)
    highlight.add(`${seat}|zone${step.highlight.zone}`);

  const coach = (
    <div className={styles.promptBody} data-testid="tutorial-coach">
      <h2>Coach</h2>
      {run.caption && <p data-testid="tutorial-caption">Bot: {run.caption}</p>}
      {done ? (
        <p data-testid="tutorial-done">
          You won! That's a whole game of GojiSim. Play a normal game against
          the bot with the same decks from the menu.
        </p>
      ) : step?.who === "player" ? (
        <>
          <p data-testid="tutorial-text">{step.coach}</p>
          {/* The board has no Pass of its own (it's in /play's prompt panel): the coach's. */}
          {pass && (
            <button
              type="button"
              className={`${styles.button} ${styles.passButton}`}
              data-testid="pass"
              onClick={() => take(pass)}
            >
              End main phase
            </button>
          )}
        </>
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
      <p>
        {signedIn ? (
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              setNote(null);
              setReporting(true);
            }}
            data-testid="tutorial-report-bug"
          >
            Report bug
          </button>
        ) : (
          <a
            href={`/login?next=${encodeURIComponent("/tutorial")}`}
            data-testid="tutorial-sign-in-to-report"
          >
            Sign in to report a bug
          </a>
        )}
      </p>
      {note && <p data-testid="tutorial-report-note">{note}</p>}
    </div>
  );

  const playerChoice =
    state.pendingChoice &&
    state.pendingChoice.player === seat &&
    step?.who === "player";

  // The page's class carries the board's layout (the left column's width and the theme), as /play's.
  return (
    <div className="gojisim">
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
          reporting ? (
            <ReportModal
              kind="bug"
              name={settings.reporterName}
              onSubmit={(reporter, text, _move, community) =>
                void sendReport(reporter, text, community)
              }
              onCancel={() => setReporting(false)}
            />
          ) : playerChoice ? (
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
              onePickAtATime
            />
          ) : null
        }
      />
    </div>
  );
}
