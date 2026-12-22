import { botInput, decklistsOf } from "@gojisim/bot";
import type { Action, GameState } from "@gojisim/engine";
import { useEffect, useRef, useState } from "react";
import { type BotRequest, type BotResponse, botLabel } from "./bots";
import type { Advice } from "./useAdvisor";
import { privateBotSet } from "./privateSet";
import { answerFailed, recordAnswer, recordError } from "./errors";
import { actionLabel } from "./labels";
import {
  PLAYER_IDS,
  type PlayerId,
  type Session,
  sessionFromRecord,
  withAction,
  withChoices,
} from "./session";

export interface Thinking {
  player: PlayerId;
  started: number;
  difficulty: number;
}

export interface GameSessionOptions {
  /** Whether bot labels must hide private choices (hidden cards are hidden from the viewer). */
  privateLabels?: () => boolean;
  /** Called whenever a new session starts (a new game or an import). */
  onStart?: (session: Session) => void;
  /**
   * Which new games start with bots playing: `"humanVsBot"` (default, `/debug`: two bots wait
   * for Play) or `"always"` (`/play`, which has no Play button before a game starts).
   */
  autoPlay?: "humanVsBot" | "always";
  /**
   * While true (`/play` history view, M5d), a bot keeps thinking but its answer waits, and is
   * applied once `hold` is false again.
   */
  hold?: boolean;
  /**
   * While true (`/play` card animations, M5f), no new bot decision starts; the bot's delay
   * starts once it is false, so the delay runs after its last move's animation.
   */
  pause?: boolean;
  /**
   * #365 Kaiju Classroom: while this says so for the session, no bot decision starts (the player
   * is playing the bot's turn, or rating it). It reads the session only, so the bot waits from the
   * very render that reaches the position; a new session (a Classroom turn saved) asks again.
   */
  waits?: (session: Session) => boolean;
  /**
   * #478 (gap 2): whether to ask the worker for each bot decision's trace (Kaiju Classroom, or
   * "Show bot thinking"). The same search and seed, so the move doesn't change; read at each
   * request. The traced decisions are `botDecisions`.
   */
  trace?: () => boolean;
}

/**
 * Game session logic shared by `/debug` and `/play` (M5a): the record and its states, stepping
 * through them, seats, and bot seats thinking in a Web Worker with a delay, Play / Pause / Step,
 * plus import and export. The worker gets each bot's `BotInput` only, never the real state.
 */
/** A bot decision asked of the worker: its position, and (#478) who decides on which turn. */
interface Job {
  id: number;
  posted: boolean;
  key: number;
  player?: PlayerId;
  turn?: number;
}

export function useGameSession(options: GameSessionOptions = {}) {
  const [session, setSession] = useState<Session | null>(null);
  const [playing, setPlaying] = useState(false);
  const [stepping, setStepping] = useState(false);
  const [delay, setDelay] = useState(600);
  const [thinking, setThinking] = useState<Thinking | null>(null);
  const [now, setNow] = useState(0);
  const [botMs, setBotMs] = useState<number[]>([]);
  const [botError, setBotError] = useState<string | null>(null);
  // #478 (gap 2): the bot's traced decisions this session, oldest first.
  const [botDecisions, setBotDecisions] = useState<Advice[]>([]);
  const workerRef = useRef<Worker | null>(null);
  const jobRef = useRef<Job | null>(null);
  const nextJobId = useRef(1);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  // Pause also drops a decision already in flight, so no new bot action lands after it.
  const runningRef = useRef(false);
  runningRef.current = playing || stepping;
  const heldRef = useRef<{
    reply: BotResponse;
    job: Job;
  } | null>(null);

  const state = session
    ? (session.states[session.position] as GameState)
    : null;
  const seats = session?.seats;
  const botSeats = seats
    ? PLAYER_IDS.filter((id) => seats[id].kind === "bot")
    : [];
  const humanSeats = seats
    ? PLAYER_IDS.filter((id) => seats[id].kind === "human")
    : [];
  const decider = state
    ? ((state.pendingChoice?.player ?? state.turnPlayer) as PlayerId)
    : null;
  const botToMove =
    !!state && !!seats && decider !== null && seats[decider]?.kind === "bot";

  const startSession = (next: Session, autoPlay: boolean) => {
    jobRef.current = null;
    heldRef.current = null;
    setThinking(null);
    setBotMs([]);
    setBotError(null);
    setBotDecisions([]);
    setSession(next);
    const bots = PLAYER_IDS.filter(
      (id) => next.seats[id].kind === "bot",
    ).length;
    // Human vs bot: the bot plays at once. Bot vs bot: press Play, unless the screen says always.
    const always = optionsRef.current.autoPlay === "always";
    setPlaying(autoPlay && (bots === 1 || (always && bots === 2)));
    setStepping(false);
    optionsRef.current.onStart?.(next);
  };

  /** Applies a bot's answer, unless the game has moved on since it was asked. */
  const applyReply = (
    reply: Extract<BotResponse, { action: unknown }>,
    job: Job,
  ) => {
    setBotMs((ms) => [...ms, reply.ms]);
    setStepping(false);
    if (reply.trace && job.turn !== undefined && job.player) {
      const decision: Advice = {
        actionIndex: job.key,
        player: job.player,
        turn: job.turn,
        trace: reply.trace,
        plan: reply.plan ?? [],
        ...(reply.story ? { story: reply.story } : {}),
      };
      setBotDecisions((list) => [
        ...list.filter((d) => d.actionIndex < job.key),
        decision,
      ]);
    }
    setSession((prev) => {
      if (
        !prev ||
        prev.position !== job.key ||
        prev.record.actions.length !== job.key
      )
        return prev;
      const current = prev.states[prev.position] as GameState;
      const who = current.pendingChoice?.player ?? current.turnPlayer;
      const seat = prev.seats[who as PlayerId];
      if (seat?.kind !== "bot") return prev;
      try {
        return withAction(
          prev,
          reply.action,
          botLabel(
            current,
            reply.action,
            seat.difficulty,
            optionsRef.current.privateLabels?.() ?? true,
          ),
        );
      } catch (err) {
        recordError(err, "bot");
        setBotError(String(err));
        setPlaying(false);
        return prev;
      }
    });
  };
  const applyReplyRef = useRef(applyReply);
  applyReplyRef.current = applyReply;

  // Back to live: apply the answer that arrived while viewing history.
  const hold = options.hold ?? false;
  const pause = options.pause ?? false;
  useEffect(() => {
    const held = heldRef.current;
    if (hold || !held) return;
    heldRef.current = null;
    jobRef.current = null;
    if ("action" in held.reply) applyReplyRef.current(held.reply, held.job);
  }, [hold]);

  // The worker answers one decision at a time; a stale answer (the game moved on) is dropped.
  useEffect(() => {
    const worker = new Worker(new URL("./botWorker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (event: MessageEvent<BotResponse>) => {
      const reply = event.data;
      const job = jobRef.current;
      if (!job || job.id !== reply.id) return;
      jobRef.current = null;
      setThinking(null);
      if (!runningRef.current) return;
      if ("error" in reply) {
        recordError(reply.error, "bot");
        setBotError(reply.error);
        setPlaying(false);
        return;
      }
      if (optionsRef.current.hold) {
        // Viewing history: keep the answer, and the job, until back to live.
        heldRef.current = { reply, job };
        jobRef.current = job;
        return;
      }
      applyReply(reply, job);
    };
    workerRef.current = worker;
    return () => worker.terminate();
  }, []);

  // When a bot seat must decide (at the end of the record, while playing or stepping), ask the
  // worker after the delay. The worker gets the bot's input only, never the real state.
  useEffect(() => {
    if (!session || !state || !botToMove || state.result) return;
    if (session.position !== session.record.actions.length) return;
    if (!playing && !stepping) return;
    if (pause) return;
    if (optionsRef.current.waits?.(session)) return;
    if (jobRef.current) return;
    const who = decider as PlayerId;
    const seat = session.seats[who];
    if (seat.kind !== "bot") return;
    const key = session.record.actions.length;
    const job: Job = {
      id: nextJobId.current++,
      posted: false,
      key,
      player: who,
      turn: state.turn,
    };
    jobRef.current = job;
    const timer = setTimeout(() => {
      // Only the bot's own decklist reaches the worker (Q42: the opponent's is presented, never
      // shown); the game's start date sets the restriction list a guessed deck follows.
      const { rng: _rng, ...input } = botInput(
        state,
        who,
        decklistsOf(session.record.decks),
        () => 0,
        { difficulty: seat.difficulty },
        session.record.deckLegality?.[0]?.asOf,
      );
      job.posted = true;
      setThinking({
        player: who,
        started: performance.now(),
        difficulty: seat.difficulty,
      });
      const request: BotRequest = {
        id: job.id,
        input,
        seed: `${session.botSeed}-${key}`,
        difficulty: seat.difficulty,
        ...(privateBotSet() ? { privateSet: privateBotSet()! } : {}),
        ...(optionsRef.current.trace?.() ? { trace: true } : {}),
      };
      workerRef.current?.postMessage(request);
    }, delay);
    return () => {
      clearTimeout(timer);
      if (jobRef.current === job && !job.posted) jobRef.current = null;
    };
  }, [session, state, botToMove, decider, playing, stepping, delay, pause]);

  // The thinking indicator's clock.
  useEffect(() => {
    if (!thinking) return;
    const timer = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(timer);
  }, [thinking]);

  /** A human action at the viewer's position (asks before dropping later actions). */
  const takeAction = (action: Action) => {
    // #778: once the game has a result, a stray action (a Concede confirmed after the bot's winning
    // move) is dropped, not sent to the engine and reported as a crash.
    if (!session || !state || state.result) return;
    const later = session.record.actions.length - session.position;
    if (
      later > 0 &&
      !window.confirm(
        `Taking an action here drops the ${later} later action(s). Continue?`,
      )
    )
      return;
    // #105: kept before it is applied, so a report has it even when applying throws.
    recordAnswer(action, actionLabel(state, action));
    try {
      setSession(withAction(session, action));
    } catch (err) {
      answerFailed(err);
      window.alert(String(err));
    }
  };

  /** A confirmed multi-card pick (Tester fixes 1): the picks in order, then Done if `done`. */
  const takeChoices = (
    player: PlayerId,
    optionIds: readonly string[],
    done: boolean,
  ) => {
    if (!session || !state || state.result) return;
    const choice = state.pendingChoice;
    if (choice)
      recordAnswer(
        {
          type: "choose",
          player,
          choiceId: choice.id,
          optionId: optionIds[0] ?? "done",
        },
        `picks ${[...optionIds, ...(done ? ["done"] : [])].join(", ")}`,
      );
    try {
      setSession(withChoices(session, player, optionIds, done));
    } catch (err) {
      answerFailed(err);
      window.alert(String(err));
    }
  };

  /**
   * Loads an exported game record. In `/debug` it opens paused (replays never re-run a bot; press
   * Play to continue); `/play` passes `autoPlay` so its bot seats carry on. Returns an error
   * message, or `null`.
   */
  const importRecord = async (
    file: File,
    autoPlay = false,
  ): Promise<string | null> => {
    try {
      startSession(sessionFromRecord(await file.text()), autoPlay);
      return null;
    } catch (err) {
      return String(err);
    }
  };

  return {
    session,
    setSession,
    state,
    decider,
    botToMove,
    botSeats,
    humanSeats,
    startSession,
    takeAction,
    takeChoices,
    importRecord,
    playing,
    setPlaying,
    stepping,
    setStepping,
    delay,
    setDelay,
    thinking,
    now,
    botMs,
    botError,
    botDecisions,
  };
}
