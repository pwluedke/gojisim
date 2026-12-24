import {
  type Action,
  type ClassroomRating,
  combosInGame,
  type ComboHit,
  type CommunityPost,
  type GameState,
  getLegalActions,
  type MatchMode,
  stepPhase,
  type AdviceAnswer,
  type AdviceReason,
  type ClassroomAdvice,
} from "@gojisim/engine";
import { BOT_VERSION } from "@gojisim/bot";
import { validateDeck } from "@gojisim/cards";
import { useEffect, useMemo, useRef, useState } from "react";
import "../theme.css";
import {
  betaShowsBotHand,
  botLabel,
  difficultyName,
  lockSeat,
} from "../game/bots";
import { actionLabel, choiceHeading, choiceSource } from "../game/labels";
import type { SeatConfig } from "../game/bots";
import type { DeckOption } from "../game/decks";
import {
  canUndoSession,
  downloadRecord,
  downloadText,
  newSession,
  PLAYER_IDS,
  type PlayerId,
  prePickSession,
  type Session,
  undoConfirmed,
} from "../game/session";
import { useGameSession } from "../game/useGameSession";
import {
  ANNOUNCED_KINDS,
  type AnnounceNames,
  announce,
  lineMs,
  PACE_CONFIRM,
  paceLabel,
} from "../game/announce";
import {
  botMoveAt,
  fetchConfig,
  type BotMoveRef,
  latestBotMove,
  recentBotMoves,
  type SiteConfig,
  testSiteEnabled,
  uploadRecord,
  CRASH_TOAST,
  crashToReport,
  withBugReport,
  withCrash,
  whenAt,
  withFeedback,
  withIdea,
  withOpponentHandShown,
} from "../game/collection";
import {
  clearCapture,
  getLastAnswer,
  getLastError,
  installErrorCapture,
  onError,
} from "../game/errors";
import { FloatingWindow } from "./FloatingWindow";
import { ReportModal } from "./ReportModal";
import { AdvisorPanel, BotThinking } from "./AdvisorPanel";
import { ClassroomCompare, ClassroomSame } from "./ClassroomCompare";
import { type Advice, useAdvisor } from "../game/useAdvisor";
import { useOnlineAdvisor } from "../game/useOnlineAdvisor";
import {
  botTurnLabels,
  classroomBotSeat,
  classroomSandbox,
  classroomStage,
  differenceName,
  sandboxEnd,
  withClassroomAdvice,
  withClassroomRating,
  withClassroomSubmit,
} from "../game/classroom";
import { TestSitePanel } from "./TestSitePanel";
import type { OnlinePlay } from "../online/useOnline";
import styles from "./Board.module.css";
import { BoardView, STEP_NAMES } from "./BoardView";
import { ThemeHeader } from "../ThemeHeader";
import { LeaveGameModal } from "./LeaveGameModal";
import { BattleLog } from "./BattleLog";
import { FightCard, type FightSide } from "./FightCard";
import { buildLog } from "./logLines";
import { logFileName, logText, localDate } from "./logText";
import { ChoiceModal } from "./ChoiceModal";
import { ZoneTray } from "./ZoneTray";
import { ComboModal } from "./ComboModal";
import { type Combo, getCombos } from "@gojisim/cards";

import { cardByNumber } from "../game/labels";
import { FirstPick } from "./FirstPick";
import {
  lastLine,
  type OutcomeKey,
  outcomeHeading,
  outcomeKey,
  pickLine,
  rememberLine,
} from "./gameOver";
import { SearchModal } from "./SearchModal";
import { type SearchResult, searchResults } from "./searches";
import { NewGame } from "./NewGame";
import { RulesPanel } from "../rules/RulesPanel";
import { boardModel, bottomPlayer } from "./model";
import { HoverPreviewContext, visibleCards } from "./Preview";
import {
  type AnimationSpeed,
  THEME_NAMES,
  THEMES,
  type Theme,
  useSettings,
} from "./settings";
import { MAT_MAX_BYTES } from "./matStore";
import { useCustomMat } from "./useCustomMat";
import { SoundPlayer, slamCues, stepIsHeard, stepSounds } from "../game/sounds";
import { fetchMyGame } from "../account";
import { PlayerBadge } from "../PlayerBadge";
import { WhatsNew } from "../WhatsNew";
import { cardImage } from "../game/cardImage";

/** A combo hit's data entry (name, cards, steps, result). */
const comboOf = (hit: ComboHit): Combo | undefined =>
  getCombos().find((c) => c.id === hit.comboId);

/** Where a bot action landed on the board, as `<player>|<destination>` (M5c move highlight). */
function landing(before: GameState, action: Action): Set<string> {
  const p = action.player;
  switch (action.type) {
    case "playBattle":
      return new Set([`${p}|zone:${action.zone}`]);
    case "activateStrategy":
      return new Set([`${p}|strategy:${action.strategyZone}`]);
    case "playMonster":
      return new Set([`${p}|monster`]);
    case "gainRage":
      return new Set([`${p}|rage`]);
    case "invade":
    case "invadeFromDeck":
      return new Set([`${p}|discard`, `${p}|monster`]);
    case "choose": {
      if (before.pendingChoice?.kind !== "zone") return new Set();
      const [owner, zone] = action.optionId.split(":");
      return new Set([`${owner}|zone:${zone}`]);
    }
    default:
      return new Set();
  }
}

/** The keyboard shortcuts (M5d), as the ? list shows them. */
const SHORTCUTS: [string, string][] = [
  ["Space", "Pass (the prompt panel's main button)"],
  [
    "1 to 9",
    "Pick an option in a choice, numbered left to right (search cards have no number badges); in a pick of 2 or more cards, select or deselect it",
  ],
  ["Enter", "Confirm the selected cards in a pick of 2 or more"],
  ["B", "View the board behind a choice, search or pick, and return"],
  ["H", "Expand / close the hand"],
  [
    "Esc",
    "Cancel the selected card or a choice's selection, return from the board view, close the expanded hand, a dialog or the preview",
  ],
  ["L", "Collapse / expand the battle log"],
  ["M", "Mute / unmute the sound effects"],
  [
    "U",
    "Undo your last action, or a whole confirmed pick of cards (Casual games, back to the last draw, search, reveal, shuffle, random result or opponent action)",
  ],
  ["?", "Show / hide this list"],
];

/** The last bot move: its toast line and, for the delay time, where it landed. */
interface BotMove {
  id: number;
  text: string;
  highlight: Set<string>;
}

/** A bot announcement line: shown for `ms`, or until OK with the Confirm pace (`null`). */
interface Announcement {
  id: number;
  text: string;
  ms: number | null;
}

/** A game set up on the new-game screen, waiting for the First / Second pick (M5e). */
interface PendingGame {
  seed: number;
  picked: [DeckOption, DeckOption];
  seats: Record<PlayerId, SeatConfig>;
  matchMode: MatchMode;
  /** M5h #13: the human sees the bot's hand. */
  showOpponentHand: boolean;
  /** #365: Kaiju Classroom (the player plays each bot turn first). */
  classroom: boolean;
  picker: PlayerId;
  /** The card (0 or 1) that reads First for the picker: the seed decides (6.3.1.4). */
  firstCard: 0 | 1;
}

/**
 * `/play` (M5a to M5h): the new-game screen and the First / Second pick, then the board, with the
 * prompt panel (and Casual undo), the choice and search modals and the bot's move toast. It is
 * human vs bot (or two bots) only: M5h removed hotseat until M9 adds online play.
 */
/** #478 phase 4: no legal moves (a stable empty list, so the online Advisor waits). */
const EMPTY_ACTIONS: readonly Action[] = [];

/**
 * M9b: `useGameSession`'s answer for a head to head game: the server's session, no bot, and moves
 * sent to the server. Undo and the record helpers that change the session locally do nothing.
 */
function onlineGame(
  local: ReturnType<typeof useGameSession>,
  online: OnlinePlay,
): ReturnType<typeof useGameSession> {
  const session = online.game?.session ?? null;
  const state = session
    ? (session.states[session.position] as GameState)
    : null;
  return {
    ...local,
    session,
    setSession: () => {},
    state,
    decider: state
      ? ((state.pendingChoice?.player ?? state.turnPlayer) as PlayerId)
      : null,
    botToMove: false,
    botSeats: [],
    humanSeats: online.seat ? [online.seat] : [],
    startSession: () => {},
    takeAction: online.takeAction,
    takeChoices: (_player, optionIds, done) =>
      online.takeChoices(optionIds, done),
    importRecord: async () => "A head to head game can't load a record.",
    playing: false,
    thinking: null,
  };
}

/**
 * M9b: a head to head game in place of the local one: the server's session, legal actions and
 * boards, and moves sent to the server (`online/useOnline.ts`). Without it, `/play` as before.
 */
export function PlayScreen({ online }: { online?: OnlinePlay } = {}) {
  const [settings, updateSettings] = useSettings();
  // Read by the bot session at each request (#478: whether to trace).
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [botMove, setBotMove] = useState<BotMove | null>(null);
  // Bot announcements: the lines waiting (the first shows), the action count seen last, and the
  // first action index that may be announced (a loaded record's actions are history).
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const announceFrom = useRef(0);
  const lastCount = useRef(0);
  // Sound effects: the player, the action count heard last, and the first action index that plays
  // (a loaded record's actions are history, like its animations).
  const sounds = useRef(new SoundPlayer());
  const heardCount = useRef(0);
  const soundFrom = useRef(0);
  const loadedGame = useRef(false);
  // The game ended in this page (not a loaded finished one): its game-over modal plays a stinger.
  const endedHere = useRef(false);
  const [confirming, setConfirming] = useState<
    "pass" | "concede" | "showHand" | "move" | null
  >(null);
  // #355: the move waiting for Confirm moves' Confirm or Cancel (nothing is sent until then).
  const [pendingMove, setPendingMove] = useState<Action | null>(null);
  // M5d: the read-only history view (a session position), the log (L), and the overlays (H, ?).
  const [historyAt, setHistoryAt] = useState<number | null>(null);
  const [overlay, setOverlay] = useState<"hand" | "shortcuts" | null>(null);
  // M5e: the game waiting for its First / Second pick, and human searches waiting for Confirm.
  const [pending, setPending] = useState<PendingGame | null>(null);
  // #183: the setup the current game was started with, for Rematch (none for a loaded record).
  const lastSetup = useRef<Omit<PendingGame, "picker" | "firstCard"> | null>(
    null,
  );
  // M13b: the server's Test Site switch, the open Bad Bot! / Report bug popup, the panel's note
  // (where the Report bug file went, or how a Bad Bot! send went), and whether the bot's hand
  // shows now (the record keeps its flag even after it is turned off).
  const [config, setConfig] = useState<SiteConfig | null>(null);
  // #211: the header's home link asked to leave a game in progress.
  const [leaving, setLeaving] = useState(false);
  const [reporting, setReporting] = useState<
    "badBot" | "goodBot" | "bug" | "idea" | null
  >(null);
  const [note, setNote] = useState<string | null>(null);
  const [showHand, setShowHand] = useState(false);
  // The result each game started with: a game that ends here (not a loaded finished one) uploads.
  const startResult = useRef<GameState["result"]>(null);
  useEffect(() => {
    let live = true;
    void fetchConfig().then((c) => live && setConfig(c));
    return () => {
      live = false;
    };
  }, []);
  // #105: the page's uncaught errors, for Report bug.
  useEffect(() => installErrorCapture(), []);
  const testSite = testSiteEnabled(config);
  const [searches, setSearches] = useState<SearchResult[]>([]);
  // Log entries already checked for searches (a loaded record's searches are history).
  const seenLog = useRef(0);
  // M5f: card animations lock input and hold the bot; the custom mat image setting.
  const [animating, setAnimating] = useState(false);
  const customMat = useCustomMat();
  // M5g: combos waiting for (or showing in) the combo modal, and the steps already checked.
  const [callouts, setCallouts] = useState<ComboHit[]>([]);
  const lastCombo = useRef(0);
  // M5h #11: the rules panel, open at a rule number ("" from the Rules button: at the top).
  const [rulesAt, setRulesAt] = useState<string | null>(null);
  // M5h #17: the game-over modal's outcome and line, once the game ends; `closed` after Close.
  const [gameOver, setGameOver] = useState<{
    key: OutcomeKey;
    line: string;
    closed: boolean;
  } | null>(null);
  // `/play` never shows hidden cards, so bot labels always keep private choices private.
  // Bot seats play at once, two bots included (`/play` has no Play button before a game).
  // A game starting in this screen: a new or loaded local game, or a head to head game arriving
  // from the server (M9b; a rejoin's earlier actions are history, like a loaded record's).
  const onSessionStart = (next: Session) => {
    const start = next.states[next.position] as GameState;
    clearCapture();
    setHistoryAt(null);
    setSearches([]);
    setNote(null);
    setReporting(null);
    setShowHand(next.record.showOpponentHand === true);
    startResult.current = start.result;
    seenLog.current = start.log.length;
    // A loaded record's combos are history: no callouts for them.
    setCallouts([]);
    setGameOver(null);
    lastCombo.current = next.record.actions.length;
    setAnnouncements([]);
    announceFrom.current = next.record.actions.length;
    lastCount.current = next.record.actions.length;
    soundFrom.current = next.record.actions.length;
    heardCount.current = next.record.actions.length;
    loadedGame.current = next.record.actions.length > 0;
  };
  const startedRef = useRef(onSessionStart);
  startedRef.current = onSessionStart;
  // While the history view or a search result is open, a bot's answer waits.
  // A combo modal holds the bot too (M5g), until it is closed.
  // The First / Second pick holds the bot on the board under it.
  // A bot announcement holds the bot too, until its time is up or OK is pressed.
  const hold =
    announcements.length > 0 ||
    historyAt !== null ||
    searches.length > 0 ||
    callouts.length > 0 ||
    pending !== null ||
    reporting !== null ||
    leaving;
  // While cards move or a combo modal is open, no bot decision starts; nor while a Bad Bot! or
  // Report bug popup is open (M13b).
  const pause =
    announcements.length > 0 ||
    animating ||
    callouts.length > 0 ||
    pending !== null ||
    reporting !== null ||
    leaving;
  const local = useGameSession({
    privateLabels: () => true,
    autoPlay: "always",
    onStart: (next: Session) => startedRef.current(next),
    hold,
    pause,
    // #365: in a Kaiju Classroom game the bot waits while the player plays its turn or rates it.
    waits: (s) => classroomStage(s) !== null,
    // #478 (gap 2): the bot's decisions keep their traces in Kaiju Classroom (its turn's Why) and
    // with "Show bot thinking" (testers only).
    trace: () =>
      !!local.session?.record.classroom ||
      (testSite && settingsRef.current.showBotThinking),
  });
  // #365 Kaiju Classroom: the sandbox the player plays the bot's turn in. Its own session and bot
  // worker (the bot answers any choice of the player's own seat there); the real game never sees
  // it. `sandboxFrom` is the real position it started from.
  const sandboxGame = useGameSession({
    privateLabels: () => true,
    autoPlay: "always",
    hold,
    pause,
  });
  const [sandboxFrom, setSandboxFrom] = useState<number | null>(null);
  const stage = useMemo(
    () => (!online && local.session ? classroomStage(local.session) : null),
    [online, local.session],
  );
  const inSandbox =
    stage?.kind === "play" &&
    sandboxFrom === stage.actionIndex &&
    sandboxGame.session !== null;
  // #478: the Classroom advisor, at the player's own decisions at the live end of a local game.
  const advisorSession = online ? null : local.session;
  const advisorState = advisorSession
    ? (advisorSession.states[advisorSession.position] ?? null)
    : null;
  const advisorPlayer = advisorState
    ? ((advisorState.pendingChoice?.player ??
        advisorState.turnPlayer) as PlayerId)
    : null;
  const advisorOn =
    !!advisorSession?.record.classroom &&
    advisorSession.position === advisorSession.record.actions.length &&
    stage === null &&
    !inSandbox &&
    advisorState?.result === null &&
    advisorPlayer !== null &&
    advisorSession.seats[advisorPlayer]?.kind === "human";
  const {
    advice,
    thinking: advising,
    turnPlan,
  } = useAdvisor(advisorSession, advisorState, advisorOn);
  const adviceAnswers = advisorSession?.record.classroomAdvice ?? [];
  /** An answer to `advice` as the record keeps it (Kaiju Classroom, and #478 phase 4 online). */
  const adviceEntry = (
    advice: Advice,
    label: (a: Action) => string,
    answer: AdviceAnswer,
    reason?: AdviceReason,
    note?: string,
    community?: CommunityPost,
  ): ClassroomAdvice => ({
    actionIndex: advice.actionIndex,
    player: advice.player,
    turn: advice.turn,
    pick: advice.trace.pick,
    pickLabel: label(advice.trace.pick),
    alternatives: advice.trace.alternatives.map((a) => ({
      label: label(a.action),
      visits: a.visits,
      winRate: a.winRate,
    })),
    rules: advice.trace.rules.map((r) => ({
      id: r.id,
      effect: r.effect,
      text: r.text,
    })),
    answer,
    ...(reason ? { reason } : {}),
    ...(note ? { note } : {}),
    ...(advice.story ? { why: advice.story } : {}),
    ...(community ? { community } : {}),
    botVersion: BOT_VERSION,
    at: new Date().toISOString(),
  });
  const answerAdvice = (
    answer: AdviceAnswer,
    reason?: AdviceReason,
    note?: string,
    community?: CommunityPost,
  ) => {
    if (!advice || !advisorState) return;
    const entry = adviceEntry(
      advice,
      (a) => actionLabel(advisorState, a),
      answer,
      reason,
      note,
      community,
    );
    local.setSession((s) => (s ? withClassroomAdvice(s, entry) : s));
  };
  // M9b: a head to head game uses the server's session, legal actions and boards instead.
  const real = online ? onlineGame(local, online) : local;
  // #478 phase 4: the Advisor in a casual game against a person, once both agreed; each player
  // turns their own on, it runs in their own browser, and the other player sees it's on.
  const onlineAdvisor = online?.message?.advisor ?? null;
  // #478 phase 4: this player's answers in this game, as the server saved them.
  const [onlineAnswers, setOnlineAnswers] = useState<ClassroomAdvice[]>([]);
  const onlineAdvisorOn =
    !!onlineAdvisor?.allowed &&
    onlineAdvisor.you &&
    online?.message?.phase === "playing";
  const { advice: onlineAdvice, thinking: onlineAdvising } = useOnlineAdvisor({
    enabled: onlineAdvisorOn,
    gameId: online?.gameId ?? "",
    view: online?.message?.model?.view ?? null,
    legal: online?.message?.legal ?? EMPTY_ACTIONS,
    seq: online?.message?.seq ?? 0,
    deck: online?.advisorDeck ?? null,
  });
  const game = inSandbox ? sandboxGame : real;
  const onlineEpoch = online?.game?.epoch;
  useEffect(() => {
    const next = online?.game?.session;
    if (next) onSessionStart(next);
  }, [onlineEpoch]);
  // The history view online: a past board the browser lacks comes from the server.
  useEffect(() => {
    if (online && historyAt !== null) online.ensureBoard(historyAt);
  }, [online, historyAt]);
  // #151: "Load" in My games opens /play?load=<game id>: the player's own record, from the server.
  const { importRecord } = game;
  const loadedFromUrl = useRef(false);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("load");
    // Once for the page's URL (importRecord is a new function each render).
    if (!id || loadedFromUrl.current) return;
    loadedFromUrl.current = true;
    void fetchMyGame(id).then((text) => {
      // #244: with autoPlay, as the setup screen's Load does, so a bot seat carries on.
      if (text) void importRecord(new File([text], "game.json"), true);
    });
  }, [importRecord]);
  const { session, state } = game;
  const { setDelay } = game;
  // #95: the first error from the app's own code in a game uploads the record with it (Test Site
  // and sharing on), once per game, and one toast says so. The ref keeps the listener current.
  const [crashToast, setCrashToast] = useState(false);
  // #365: the real game's record, never the Classroom sandbox's.
  const crashPage = useRef({
    session: real.session,
    testSite,
    share: settings.shareGames,
  });
  crashPage.current = {
    session: real.session,
    testSite,
    share: settings.shareGames,
  };
  const setGameSession = real.setSession;
  useEffect(
    () =>
      onError((error) => {
        const page = crashPage.current;
        if (!page.session) return;
        const crash = crashToReport(page.session, error, {
          testSite: page.testSite,
          shareGames: page.share,
          origin: window.location.origin,
          lastAnswer: getLastAnswer(),
        });
        if (!crash) return;
        const next = withCrash(page.session, crash);
        // Before the re-render, so a second error right after doesn't send again.
        crashPage.current = { ...page, session: next };
        setGameSession((s) => (s ? withCrash(s, crash) : s));
        void uploadRecord(next).then((sent) => {
          if (!sent) return;
          setCrashToast(true);
          window.setTimeout(() => setCrashToast(false), 8000);
        });
      }),
    [setGameSession],
  );
  useEffect(() => setDelay(settings.botDelay), [setDelay, settings.botDelay]);

  // M9b: the other player in a head to head game goes by their name.
  const opponentName = online?.message?.opponent?.name ?? "Opponent";
  // #664 (Goldfish): both seats human, one person playing both sides; the log and choices say
  // "P1" and "P2" (as Hotseat did, decision 226).
  const goldfish =
    !online &&
    !!session &&
    PLAYER_IDS.every((id) => session.seats[id].kind === "human");
  const name = (id: string) => {
    if (goldfish) return id;
    const kind = session?.seats[id as PlayerId]?.kind;
    return kind === "human" ? "You" : kind === "online" ? opponentName : "Bot";
  };
  // Announcements name the bot "Bot" (or "Bot P1" / "Bot P2" between two bots) and the human's
  // cards "your".
  const twoBots =
    !!session && PLAYER_IDS.every((id) => session.seats[id].kind === "bot");
  const announceNames: AnnounceNames = {
    subject: (player) =>
      online ? opponentName : twoBots ? `Bot ${player}` : "Bot",
    whose: (owner, actor) =>
      owner === actor
        ? "its"
        : session?.seats[owner as PlayerId]?.kind === "human"
          ? "your"
          : online
            ? `${opponentName}'s`
            : `Bot ${owner}'s`,
  };
  const liveBottom =
    state && session ? bottomPlayer(state, session.seats) : null;
  // #664 (Goldfish, cover on): the board stays covered after the player to decide changes, until
  // the next player says they're at the device.
  const [coveredFor, setCoveredFor] = useState<PlayerId | null>(null);
  const shownFor = useRef<PlayerId | null>(null);
  useEffect(() => {
    if (!goldfish || !settings.goldfishCover || !liveBottom) {
      shownFor.current = liveBottom;
      setCoveredFor(null);
      return;
    }
    if (shownFor.current !== null && shownFor.current !== liveBottom)
      setCoveredFor(liveBottom);
    shownFor.current = liveBottom;
  }, [goldfish, settings.goldfishCover, liveBottom]);
  // M5g: every combo in the game so far, from the record's steps (an undo drops its combos).
  const combos = useMemo(
    () => (session ? combosInGame(session.states, session.record.actions) : []),
    [session],
  );
  // Illegal decks (Casual) keep a warning on their mat all game: the legality the record stored at
  // game start, worded from the deck and that start date.
  const decks = session?.record.decks;
  const legality = session?.record.deckLegality;
  const deckWarnings = useMemo(() => {
    const warnings: Record<string, string[]> = {};
    for (const entry of legality ?? []) {
      const deck = decks?.find((d) => d.id === entry.player);
      if (entry.legal || !deck) continue;
      // M13b: plain reasons naming the cards ("Gravity Beam (EBP01-079): banned since Sep 1, 2026").
      warnings[entry.player] = validateDeck(
        deck,
        new Date(entry.asOf),
      ).failures.flatMap((f) => f.reasons);
      // A deck checked legal again today (a list changed) still shows the rules it failed then.
      if (warnings[entry.player]?.length === 0)
        warnings[entry.player] = entry.failedRules;
    }
    return warnings;
  }, [decks, legality]);
  const lines = useMemo(
    () =>
      session && liveBottom ? buildLog(session, liveBottom, name, combos) : [],
    // `name` follows the seats, which belong to the session.
    [session, liveBottom, combos],
  );
  /** A combo's player as the callout names it: "You", "Bot (Hard)", or the seat id. */
  const comboWho = (player: string) => {
    const seat = session?.seats[player as PlayerId];
    return seat?.kind === "bot"
      ? `Bot (${difficultyName(seat.difficulty)})`
      : name(player);
  };
  // Combos from the newest step open the combo modal once the cards land, one at a time.
  useEffect(() => {
    if (!session) return;
    const live = session.position === session.record.actions.length;
    const fresh = combos.filter(
      (h) => h.actionIndex >= lastCombo.current && live,
    );
    lastCombo.current = session.record.actions.length;
    if (fresh.length && settings.comboCallouts)
      setCallouts((queue) => [...queue, ...fresh]);
    // Only a new step brings new combos.
  }, [combos]);
  const callout = callouts[0] ?? null;
  const closeCallout = () => setCallouts((queue) => queue.slice(1));

  // M5h #17: when the game ends, pick the game-over line for the human (P1 between two bots).
  // #365: the real game's result, never the Classroom sandbox's.
  const realSession = real.session;
  const result = real.state?.result ?? null;
  const realBottom =
    real.state && realSession
      ? bottomPlayer(real.state, realSession.seats)
      : null;
  useEffect(() => {
    if (!result || gameOver || !realBottom) return;
    const key = outcomeKey(result, realBottom);
    endedHere.current = !startResult.current;
    const line = pickLine(key, lastLine());
    rememberLine(line);
    setGameOver({ key, line, closed: false });
    // #778: a move, Pass or Concede still asking (the bot's winning move came first) closes:
    // there's nothing left to confirm.
    setConfirming((c) => (c === "showHand" ? c : null));
    setPendingMove(null);
  }, [result]);
  const closeGameOver = () =>
    setGameOver((g) => (g ? { ...g, closed: true } : g));
  // #768: the battle log as shown (undone lines only with Show undone); it ends with the result.
  const shownLines = settings.showUndone
    ? lines
    : lines.filter((l) => l.kind !== "undone");
  const downloadLog = () => {
    if (!session || !liveBottom) return;
    const other = PLAYER_IDS.find((id) => id !== liveBottom);
    const mine = session.record.deckNames?.[liveBottom];
    const theirs = other ? session.record.deckNames?.[other] : undefined;
    const now = new Date();
    const title = `GojiSim game log, ${localDate(now)}: ${mine ?? "your deck"} vs ${theirs ?? "their deck"}`;
    downloadText(
      logText(shownLines, title, settings.showRules),
      logFileName(now, mine, theirs),
    );
  };
  // #768: back to the main page; an online game's socket closes with the page, as leaving does.
  const returnHome = () => window.location.assign("/");

  // M13b: a game that ends here (win, loss, draw or concession) uploads its record, Bad Bot!
  // reports included, when the Test Site is on and sharing is on. A loaded finished game doesn't.
  useEffect(() => {
    if (!result || startResult.current || !realSession) return;
    startResult.current = result;
    // M9b: the server writes a head to head game's record itself.
    if (!testSite || !settings.shareGames || online) return;
    void uploadRecord(realSession);
  }, [result]);

  // #365 Kaiju Classroom. The bot's main phase begins: once its start-phase moves have shown, the
  // sandbox opens on a copy of the position, with the player in the bot's seat.
  useEffect(() => {
    if (stage?.kind !== "play" || !local.session || pending) return;
    if (sandboxFrom === stage.actionIndex && sandboxGame.session) return;
    if (animating || announcements.length > 0 || callouts.length > 0) return;
    setHistoryAt(null);
    setSearches([]);
    setSandboxFrom(stage.actionIndex);
    sandboxGame.startSession(
      classroomSandbox(local.session, stage.player),
      true,
    );
  }, [stage, pending, animating, announcements.length, callouts.length]);
  // A sandbox left over (a new game, a load) closes.
  useEffect(() => {
    if (stage?.kind === "play" || sandboxFrom === null) return;
    sandboxGame.setSession(null);
    setSandboxFrom(null);
  }, [stage]);
  // The player ends the bot's main phase in the sandbox: their turn is saved with the real record
  // (information only), the sandbox closes, and the bot plays its own turn from the position.
  const sandboxSession = sandboxGame.session;
  useEffect(() => {
    if (!inSandbox || !sandboxSession || sandboxFrom === null) return;
    if (stage?.kind !== "play" || !sandboxEnd(sandboxSession, sandboxFrom))
      return;
    const from = sandboxFrom;
    const seat = stage.player;
    local.setSession((s) =>
      s ? withClassroomSubmit(s, sandboxSession, from, seat) : s,
    );
    sandboxGame.setSession(null);
    setSandboxFrom(null);
    setHistoryAt(null);
    setSearches([]);
    setConfirming(null);
    setOverlay(null);
  }, [sandboxSession]);
  // The bot's main phase has ended: the comparison opens (`ClassroomCompare`) and the game waits
  // for the player's rating. Paul, Nov 15: the same end position opens a window too
  // (`ClassroomSame`), rated "same" when the player continues.
  const [classroomReport, setClassroomReport] = useState<
    "worse" | "better" | null
  >(null);
  const rateClassroom = (
    rating: ClassroomRating,
    reason?: string,
    feedback?: Parameters<typeof withFeedback>[1],
  ): Session | null => {
    const s = local.session;
    const at = s ? classroomStage(s) : null;
    if (!s || at?.kind !== "compare") return null;
    let next = withClassroomRating(s, at, rating, reason);
    if (feedback) next = withFeedback(next, feedback);
    local.setSession(next);
    // A game already over has uploaded; the rating goes up with it again (one file per game).
    if (!feedback && result && testSite && settings.shareGames)
      void uploadRecord(next);
    return next;
  };
  const classroomOpen = stage?.kind === "compare" || classroomReport !== null;
  // Paul, Nov 16: "XILIEN CONTROL" only while the mat in front of the player shows the bot's
  // cards (the Classroom sandbox, where the player sits in the bot's seat); with the player's own
  // cards on that mat, it's hidden, whatever the turn or the comparison.
  const classroomSeat = realSession ? classroomBotSeat(realSession) : null;
  const xilien =
    classroomSeat !== null &&
    result === null &&
    pending === null &&
    liveBottom === classroomSeat;

  // A deck search by a human seat, found or not, opens the search modal (M5e). An undo shortens
  // the log, so its searches are never shown again.
  useEffect(() => {
    if (!session || !state) return;
    if (session.position !== session.record.actions.length) return;
    const seen = seenLog.current;
    seenLog.current = state.log.length;
    if (state.log.length <= seen) return;
    const found = searchResults(session, seen, game.humanSeats);
    if (found.length) setSearches((queue) => [...queue, ...found]);
  }, [session, state]);

  // Each bot action shows a one-line toast, and lights where it landed for the delay time. With
  // "Announce bot plays" on, a banner line replaces the toast.
  const count = session?.record.actions.length ?? 0;
  useEffect(() => {
    // An undo (fewer actions) is no new action; the next action at that index is announced.
    const grew = count > lastCount.current;
    lastCount.current = count;
    if (!grew) announceFrom.current = Math.min(announceFrom.current, count);
    if (!session || count === 0 || session.position !== count || !grew) return;
    const action = session.record.actions[count - 1] as Action;
    const before = session.states[count - 1] as GameState;
    const seat = session.seats[action.player as PlayerId];
    if (seat?.kind !== "bot") return;
    if (settings.announceBotPlays && count - 1 >= announceFrom.current) {
      announceFrom.current = count;
      const line = announce(
        before,
        session.states[count] as GameState,
        action,
        announceNames,
      );
      if (ANNOUNCED_KINDS.includes(line.kind))
        setAnnouncements((queue) => [
          ...queue,
          {
            id: count,
            text: line.text,
            ms: lineMs(line.text, settings.announcePace),
          },
        ]);
    }
    setBotMove({
      id: count,
      text: botLabel(before, action, seat.difficulty, true),
      highlight: landing(before, action),
    });
    setTimeout(
      () =>
        setBotMove((m) =>
          m?.id === count ? { ...m, highlight: new Set() } : m,
        ),
      Math.max(game.delay, 600),
    );
    setTimeout(() => setBotMove((m) => (m?.id === count ? null : m)), 3000);
    // Only a new action starts a toast.
  }, [count]);

  // Sound effects: Sound and Volume, and the first click unlocks audio (browsers block it until a
  // user gesture, so nothing plays before).
  useEffect(() => {
    sounds.current.set(settings.volume / 100, settings.sound);
  }, [settings.sound, settings.volume]);
  useEffect(() => {
    const unlock = () => sounds.current.unlock();
    window.addEventListener("pointerdown", unlock, {
      capture: true,
      once: true,
    });
    return () =>
      window.removeEventListener("pointerdown", unlock, { capture: true });
  }, []);
  // Each new step of a live game plays its sounds (both players' actions), timed like its card
  // moves; history views, undos and a loaded record's actions stay silent.
  useEffect(() => {
    const grew = count > heardCount.current;
    heardCount.current = count;
    if (!grew) soundFrom.current = Math.min(soundFrom.current, count);
    if (!session) return;
    const live = session.position === count;
    if (!stepIsHeard({ grew, live, index: count - 1, from: soundFrom.current }))
      return;
    const before = session.states[count - 1] as GameState;
    const after = session.states[count] as GameState;
    sounds.current.playCues(
      stepSounds(
        after.log.slice(before.log.length),
        after.cards,
        settings.animation,
      ),
    );
  }, [count]);

  // The current announcement stays its time (Confirm: until OK or Space), then the next one shows.
  const announcement = announcements[0] ?? null;
  const announcing = announcement !== null;
  const dismissAnnouncement = () => setAnnouncements((queue) => queue.slice(1));
  // Each announcement line shows with a quiet tick.
  useEffect(() => {
    if (announcement) sounds.current.play("announce");
  }, [announcement?.id]);
  // A game that ends here plays a win or loss stinger as its game-over modal opens (after the slam,
  // the cards' moves and any announcement, like the modal).
  const gameOverShowing =
    !!gameOver &&
    !gameOver.closed &&
    (historyAt === null ||
      (!!session && historyAt >= session.states.length - 1)) &&
    !animating &&
    !announcing &&
    !callout;
  useEffect(() => {
    if (!gameOverShowing || !gameOver || !endedHere.current) return;
    endedHere.current = false;
    if (gameOver.key.startsWith("win")) sounds.current.play("win");
    else if (gameOver.key.startsWith("loss")) sounds.current.play("loss");
  }, [gameOverShowing]);
  useEffect(() => {
    if (!announcement || announcement.ms === null) return;
    const timer = setTimeout(dismissAnnouncement, announcement.ms);
    return () => clearTimeout(timer);
  }, [announcement?.id]);

  const decider = game.decider;
  const seat = decider && session ? session.seats[decider] : null;
  const human = seat?.kind === "human" && !!state && !state.result;
  // M9b: online, the server's legal actions for this seat (the browser's board has hidden cards
  // as placeholders, so it never computes them).
  const actions =
    decider && human && state
      ? (online
          ? (online.message?.legal ?? [])
          : getLegalActions(state, decider)
        ).filter((a) => a.type !== "concede")
      : [];
  const pass = actions.find((a) => a.type === "pass");
  // EBP03-004 (E21): an invasion paid with the deck's top card has no hand card to drag.
  const deckInvade = actions.find((a) => a.type === "invadeFromDeck");
  const choice = state?.pendingChoice ?? null;
  // A choice for the human opens with a soft chime (not one a loaded record stopped at).
  useEffect(() => {
    if (!choice || !human) return;
    if (loadedGame.current && count <= soundFrom.current) return;
    sounds.current.play("choice");
  }, [choice?.id]);
  // Casual undo (M5e): the deciding human takes back their own last action.
  // #824 (Monarch, Dec 23): online, the player whose own action is last may ask, even while it's
  // the other player's decision (a pass, then their start-phase draw); the server says when.
  const onlineSeat = online?.message?.you ?? null;
  const undoFor = online
    ? onlineSeat && state && !state.result
      ? onlineSeat
      : null
    : human && decider
      ? decider
      : null;
  // M9b: online, an undo is a request the other player answers (the server says when it may be
  // asked).
  // #365: in the Classroom sandbox, undo stops at the position the turn started from.
  const undoable =
    !!undoFor &&
    !!session &&
    (!inSandbox ||
      (sandboxFrom !== null && session.record.actions.length > sandboxFrom)) &&
    (online ? !!online.message?.undo.canAsk : canUndoSession(session, undoFor));
  const undo = () => {
    if (!session || !undoFor || !undoable) return;
    setConfirming(null);
    if (online) {
      online.askUndo();
      return;
    }
    // A confirmed multi-card pick is taken back whole (Tester fixes 1).
    game.setSession(undoConfirmed(session, undoFor as PlayerId));
  };
  const casual = session?.record.mode !== "tournament";

  // Ending the main phase is announced at the table and can't be taken back (Paul, M5h), so
  // every Pass asks first.
  const takePass = () => {
    if (!pass) return;
    // Off the Pass button, so a second Space reaches the dialog instead of clicking it again.
    (document.activeElement as HTMLElement | null)?.blur();
    setConfirming("pass");
  };
  // #355 Confirm moves: a hand play, a discard (invasion, rage, an ability's cost) or a strategy
  // asks first. It's before the move is sent, so the record and the opponent never see it.
  const asksFirst = (action: Action) =>
    settings.confirmMoves &&
    (action.type === "playBattle" ||
      action.type === "playMonster" ||
      action.type === "activateStrategy" ||
      action.type === "invade" ||
      action.type === "gainRage" ||
      (action.type === "choose" && state?.resolution?.stage === "cost"));
  const takeMove = (action: Action) => {
    if (!asksFirst(action)) {
      game.takeAction(action);
      return;
    }
    (document.activeElement as HTMLElement | null)?.blur();
    setPendingMove(action);
    setConfirming("move");
  };
  const cancelConfirm = () => {
    setConfirming(null);
    setPendingMove(null);
  };
  const confirmYes = () => {
    setConfirming(null);
    setPendingMove(null);
    if (confirming === "move" && pendingMove) game.takeAction(pendingMove);
    if (confirming === "pass" && pass) game.takeAction(pass);
    if (confirming === "concede" && concedeFor)
      game.takeAction({ type: "concede", player: concedeFor });
    if (confirming === "showHand") turnOnHand();
  };

  // M13b: Show opponent's hand, at any point of a game. Turning it on asks first (statistics and
  // achievements leave the game out) and flags the record for the whole game; off just hides it.
  const turnOnHand = () => {
    setShowHand(true);
    // During the First / Second pick the game isn't built yet: it starts flagged at action 0.
    if (pending) setPending({ ...pending, showOpponentHand: true });
    else game.setSession((s) => (s ? withOpponentHandShown(s) : s));
  };
  const onShowHand = (on: boolean) => {
    if (!on) setShowHand(false);
    else setConfirming("showHand");
  };

  // Keyboard shortcuts (M5d). None fires while focus is in a text field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, select, textarea, [contenteditable]")) return;
      // The First / Second pick takes its own keys (1, 2, Space, the peek key).
      if (pending) return;
      // A Confirm-pace announcement takes Space (its OK), before anything waiting behind it.
      if (
        e.key === " " &&
        announcement?.ms === null &&
        !reporting &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        dismissAnnouncement();
        return;
      }
      // Input waits while cards move (M5f) and while the combo modal is open (its own keys), and
      // while a Bad Bot! or Report bug popup is open (M13b: its own Esc).
      // #365: so does the Kaiju Classroom comparison (the game waits for its rating).
      if (
        animating ||
        callouts.length > 0 ||
        reporting ||
        leaving ||
        classroomOpen
      )
        return;
      if (e.ctrlKey || e.metaKey || e.altKey || !session) return;
      // The game-over modal takes Space and Esc (M5h #17).
      if (gameOver && !gameOver.closed) {
        if (e.key === " " || e.key === "Escape") {
          e.preventDefault();
          closeGameOver();
        }
        return;
      }
      switch (e.key) {
        case "Escape":
          setOverlay(null);
          cancelConfirm();
          return;
        case "Enter":
          // #355: Enter confirms a Confirm moves move.
          if (confirming === "move") {
            e.preventDefault();
            confirmYes();
          }
          return;
        case "?":
          setOverlay((o) => (o === "shortcuts" ? null : "shortcuts"));
          return;
        case "h":
        case "H":
          if (settings.expandedHand)
            setOverlay((o) => (o === "hand" ? null : "hand"));
          return;
        case "l":
        case "L":
          updateSettings({ logCollapsed: !settings.logCollapsed });
          return;
        case "m":
        case "M":
          updateSettings({ sound: !settings.sound });
          return;
        case "u":
        case "U":
          if (overlay || historyAt !== null || searches.length) return;
          undo();
          return;
        case " ":
          // In "End Main and move to the Counter Phase?", a second Space confirms (M5h).
          if (confirming === "pass") {
            e.preventDefault();
            confirmYes();
            return;
          }
          // Space is the main button: Pass, when no choice, dialog or overlay is open.
          if (
            choice ||
            confirming ||
            overlay ||
            historyAt !== null ||
            searches.length ||
            !pass
          )
            return;
          if (target?.closest("button")) return;
          e.preventDefault();
          takePass();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Human seats confirm every choice, even one with a single option (M5d, M5e).
  const build = (
    setup: Omit<PendingGame, "picker" | "firstCard">,
    picker?: PlayerId,
    card?: 0 | 1,
    firstPickPeeked = false,
  ) =>
    newSession(setup.seed, setup.picked, setup.seats, {
      confirmTargets: true,
      mode: setup.matchMode,
      showOpponentHand: setup.showOpponentHand,
      firstPickPeeked,
      classroom: setup.classroom,
      ...(picker && card !== undefined
        ? { firstPick: { player: picker, card } }
        : {}),
    });

  /** Starts a game from a setup: the new-game screen's, or the last one again (#183 Rematch). */
  const begin = (given: Omit<PendingGame, "picker" | "firstCard">) => {
    // Beta: every bot seat plays at the locked level, whatever the setup says, and a human's game
    // against a bot starts with Show opponent's hand on (`BETA_SHOW_BOT_HAND`).
    const kinds = [given.seats.P1.kind, given.seats.P2.kind];
    const setup = {
      ...given,
      seats: { P1: lockSeat(given.seats.P1), P2: lockSeat(given.seats.P2) },
      showOpponentHand:
        given.showOpponentHand ||
        (betaShowsBotHand() &&
          kinds.includes("human") &&
          kinds.includes("bot")),
    };
    lastSetup.current = setup;
    // The human picks; two bots, or the Skip First / Second pick setting, skip the pick.
    const picker = settings.skipFirstPick
      ? undefined
      : (["P1", "P2"] as const).find((id) => setup.seats[id].kind === "human");
    if (picker) {
      // The pick is a modal over the board (Monarch, Oct 26, 2026): the mats with the decks in
      // place, before the pick (6.3.1.4). Card 0's game tells which card is First; the decks are
      // the same either way.
      const probe = build(setup, picker, 0);
      const firstCard = probe.states[0]?.firstPlayer === picker ? 0 : 1;
      setPending({ ...setup, picker, firstCard });
      game.startSession(prePickSession(probe), true);
    } else game.startSession(build(setup), true);
  };
  /**
   * #183: the same decks, seats, bot levels and match type as the game that just ended, with a
   * new seed (a new shuffle); the record is new and uploads as usual.
   */
  const rematch = () => {
    const setup = lastSetup.current;
    if (!setup) return;
    begin({
      ...setup,
      seed: Math.floor(Math.random() * 2 ** 31),
      showOpponentHand: false,
    });
  };

  if (!session || !state)
    return (
      <div className="gojisim">
        <ThemeHeader />
        <NewGame
          onStart={(seed, picked, seats, matchMode, classroom) =>
            begin({
              seed,
              picked,
              seats,
              matchMode,
              classroom,
              // Show opponent's hand is turned on from the Test Site panel (M13b).
              showOpponentHand: false,
            })
          }
          skipFirstPick={settings.skipFirstPick}
          onSkipFirstPick={(skip) => updateSettings({ skipFirstPick: skip })}
          // #664: a record with two human seats is a Goldfish game, and loads here again.
          onLoad={async (file) => game.importRecord(file, true)}
        />
      </div>
    );

  // The history view shows an earlier state from the live viewer's side, read-only.
  const viewing =
    historyAt !== null && historyAt < session.states.length - 1
      ? historyAt
      : null;
  const shown = (
    viewing === null ? state : session.states[viewing]
  ) as GameState;
  // M9b: online, the server's board for that moment (its numbers come from the real game).
  const onlineModel = online?.game
    ? (online.game.models[viewing ?? session.position] ??
      online.message?.model ??
      null)
    : null;
  // #365: the Classroom sandbox shows the bot's view: the player's own hand stays hidden.
  const model =
    onlineModel ??
    boardModel(
      shown,
      liveBottom ?? "P1",
      // #664 (Goldfish): one person holds both hands, so both are open, unless the cover is on
      // (two people sharing the device).
      (goldfish && !settings.goldfishCover) ||
        (testSite && showHand && !inSandbox),
    );

  // Search results and combo callouts wait for a bot announcement, like for animations.
  const search = viewing === null && !announcing ? (searches[0] ?? null) : null;

  // The bottom player plays hand cards on the board (M5b) when it is their decision; otherwise
  // (a bot decides, or the game is over) the hand is locked.
  const locked =
    viewing !== null ||
    decider !== model.bottom ||
    !human ||
    animating ||
    pending !== null ||
    classroomOpen;
  // #365: there's nothing to concede in the Classroom sandbox.
  const concedeFor = inSandbox
    ? undefined
    : goldfish
      ? (liveBottom ?? undefined)
      : (game.humanSeats[0] as PlayerId | undefined);
  // Choice and search modals open once the cards have landed (M5f).
  const showModal =
    !announcing &&
    pending === null &&
    viewing === null &&
    human &&
    choice !== null &&
    decider === model.bottom &&
    !animating &&
    !classroomOpen;
  // A zone choice shows in the Prompt panel; every other choice is a modal.
  const zoneInPrompt =
    showModal && choice?.kind === "zone" && !search && !callout;
  // #357: the card a zone choice places, for the tray and the zone ghost.
  const placing =
    choice?.kind === "zone" && choice.placing !== undefined
      ? state.cards[choice.placing]
      : undefined;
  const zoneChoice = new Map<string, Action>(
    showModal && choice?.kind === "zone"
      ? actions.flatMap((a) =>
          a.type === "choose" && a.optionId !== "done"
            ? [[a.optionId, a] as const]
            : [],
        )
      : [],
  );
  // #250: zones already picked for tokens played at once show the token until the last is placed.
  const picked = new Map(
    zoneChoice.size > 0
      ? (state.pendingChoice?.picked ?? []).flatMap((p) => {
          const card = state.cards[p.cardId];
          return card ? [[p.zone, card] as const] : [];
        })
      : [],
  );
  const flags = state.turnFlags;

  const prompt =
    pending !== null ? (
      // Setup, before the First / Second pick (6.3.1.4): nothing yet says whose turn it is.
      <div className={styles.promptBody} data-testid="setup-prompt">
        Setup: pick First or Second (6.3.1.4).
      </div>
    ) : viewing !== null ? (
      <div className={styles.promptBody} data-testid="history-prompt">
        <div>
          Viewing the board on turn {shown.turn} (
          {STEP_NAMES[stepPhase(shown.currentStep)]}). Read-only.
        </div>
        <button
          type="button"
          className={styles.button}
          data-testid="back-to-live"
          onClick={() => setHistoryAt(null)}
        >
          Back to live
        </button>
      </div>
    ) : state.result ? (
      <div className={styles.promptBody}>
        <div data-testid="game-over">
          Game over: {state.result.winner ? name(state.result.winner) : "draw"}{" "}
          ({state.result.reason})
        </div>
        {lastSetup.current && (
          <button
            type="button"
            className={`${styles.button} ${styles.passButton}`}
            data-testid="rematch-prompt"
            data-primary
            onClick={rematch}
          >
            Rematch
          </button>
        )}{" "}
        <a href={online ? "/online" : "/play"}>New game</a>
      </div>
    ) : (
      <div className={styles.promptBody}>
        {inSandbox && (
          <div
            className={styles.classroomBanner}
            data-testid="classroom-banner"
          >
            <strong>Kaiju Classroom:</strong> play the bot&apos;s turn as you
            would. Nothing here changes the game. End Main to submit; then the
            bot plays its own turn.
          </div>
        )}
        <div className={styles.promptRow}>
          <span data-testid="prompt-step">
            <strong>{STEP_NAMES[stepPhase(state.currentStep)]}</strong> ·{" "}
            {name(state.turnPlayer) === "You"
              ? "your turn"
              : `${name(state.turnPlayer)}'s turn`}
          </span>
          <span className={styles.muted} data-testid="turn-flags">
            Invasion {flags.invasionUsed ? "used" : "unused"} · Monster{" "}
            {flags.monsterPlayed ? "played" : "not played"}
          </span>
          {/* #478 phase 4: the other player sees when this game's Advisor is on for them. */}
          {onlineAdvisor?.opponent && (
            <span
              className={styles.advisorBadge}
              data-testid="online-advisor-opponent"
            >
              {opponentName}&apos;s Advisor is on
            </span>
          )}
        </div>
        <div className={styles.promptRow}>
          {game.botToMove && seat?.kind === "bot" ? (
            <>
              <div data-testid="bot-thinking">
                {stage?.kind === "play" && !inSandbox
                  ? "Kaiju Classroom: the bot's turn opens for you…"
                  : game.thinking
                    ? `Bot (${difficultyName(seat.difficulty)}) is thinking… ${(
                        Math.max(0, game.now - game.thinking.started) / 1000
                      ).toFixed(1)} s`
                    : game.playing
                      ? `Bot (${difficultyName(seat.difficulty)}) is about to move…`
                      : `Paused: Bot (${difficultyName(seat.difficulty)}) is to move.`}
              </div>
              {game.botSeats.length === 2 && (
                <button
                  type="button"
                  className={styles.button}
                  data-testid={game.playing ? "bot-pause" : "bot-play"}
                  onClick={() => game.setPlaying(!game.playing)}
                >
                  {game.playing ? "Pause" : "Play"}
                </button>
              )}
            </>
          ) : zoneInPrompt ? (
            // #242: the zone prompt itself is beside your mat (`beside` below).
            <div className={styles.muted} data-testid="prompt-choice">
              {choiceHeading(state, name)}: beside your mat.
            </div>
          ) : choice && showModal ? (
            <div className={styles.muted} data-testid="prompt-choice">
              {choiceHeading(state, name)}
            </div>
          ) : (
            <>
              {deckInvade && (
                <button
                  type="button"
                  className={styles.button}
                  data-testid="invade-from-deck"
                  title={actionLabel(state, deckInvade)}
                  onClick={() => game.takeAction(deckInvade)}
                >
                  Invade with your deck&apos;s top card
                </button>
              )}
              {pass && (
                <button
                  type="button"
                  className={`${styles.button} ${styles.passButton}`}
                  data-testid="pass"
                  onClick={takePass}
                >
                  {inSandbox ? "End Main and submit [Space]" : "Pass [Space]"}
                </button>
              )}
            </>
          )}
          {casual &&
            (online ? !!undoFor : human && decider === model.bottom) && (
              <button
                type="button"
                className={styles.button}
                data-testid="undo"
                disabled={!undoable}
                title={
                  undoable
                    ? "Take back your last action [U]"
                    : online
                      ? "Nothing to undo: you can ask to take back your own last action until the other player acts"
                      : "Nothing to undo: undo stops at a draw, search, reveal, shuffle, random result or opponent action"
                }
                onClick={undo}
              >
                Undo [U]
              </button>
            )}
          {concedeFor && !state.result && (
            <button
              type="button"
              className={styles.concedeButton}
              data-testid="concede"
              onClick={() => setConfirming("concede")}
            >
              Concede
            </button>
          )}
        </div>
      </div>
    );

  // M13b: the bot action Bad Bot! and Good Bot! mark (its latest), and the popups' submit handlers.
  const badBotMove = latestBotMove(session);
  const remember = (reporter: string) =>
    reporter !== settings.reporterName &&
    updateSettings({ reporterName: reporter });
  const botMoves = recentBotMoves(session);
  const sendFeedback = async (
    kind: "bad" | "good",
    reporter: string,
    text: string,
    move: BotMoveRef | null,
    community: CommunityPost,
  ) => {
    if (!move) return;
    remember(reporter);
    setReporting(null);
    const entry = {
      kind,
      actionIndex: move.actionIndex,
      label: `${move.label} (${move.when})`,
      text,
      reporter,
      at: new Date().toISOString(),
      community,
    };
    const next = withFeedback(session, entry);
    game.setSession((s) => (s ? withFeedback(s, entry) : s));
    // The game goes on while it sends; a failed send rides along with the finished game.
    setNote("Sending…");
    setNote(
      (await uploadRecord(next))
        ? "Thanks, sent."
        : "Couldn't send. It will be sent with the finished game, and Report bug includes it.",
    );
  };
  // Report bug sends the record with the note, like Bad Bot!; a failed send, or sharing off,
  // downloads the file for the tester to send to Paul instead.
  const sendBugReport = async (
    reporter: string,
    text: string,
    community: CommunityPost,
  ) => {
    remember(reporter);
    setReporting(null);
    // #105: the open choice as shown, the last answer (even one that threw) and the last error.
    const shown = session.states[session.position] as GameState;
    const choice = shown.pendingChoice;
    const answer = getLastAnswer();
    const error = getLastError();
    const at = session.states[session.position];
    const entry = {
      actionIndex: session.position,
      ...(at ? { when: whenAt(at) } : {}),
      text,
      reporter,
      at: new Date().toISOString(),
      community,
      ...(choice
        ? {
            choice: {
              kind: choice.kind,
              heading: choiceHeading(shown, name),
              options: choice.options.map((o) =>
                actionLabel(shown, {
                  type: "choose",
                  player: choice.player,
                  choiceId: choice.id,
                  optionId: o.id,
                }),
              ),
            },
          }
        : {}),
      ...(answer ? { lastAnswer: answer } : {}),
      ...(error ? { lastError: error } : {}),
    };
    const next = withBugReport(session, entry);
    game.setSession((s) => (s ? withBugReport(s, entry) : s));
    if (!settings.shareGames) {
      downloadRecord(next);
      setNote(
        "Saved this game's record. Send the file to Paul with a few words about what went wrong.",
      );
      return;
    }
    setNote("Sending…");
    if (await uploadRecord(next)) {
      setNote("Thanks, sent.");
      return;
    }
    downloadRecord(next);
    setNote("Couldn't send. The game file was downloaded; send it to Paul.");
  };
  // Monster Island Mailbox (#107) sends the record with the suggestion at once, like Good Bot!;
  // during the First / Second pick that is the pre-pick board's record. A failed send rides
  // along with the finished game.
  const sendIdea = async (reporter: string, text: string) => {
    remember(reporter);
    setReporting(null);
    const entry = {
      kind: "idea" as const,
      actionIndex: session.position,
      text,
      reporter,
      at: new Date().toISOString(),
    };
    const next = withIdea(session, entry);
    game.setSession((s) => (s ? withIdea(s, entry) : s));
    setNote("Sending…");
    setNote(
      (await uploadRecord(next))
        ? "Thanks, sent."
        : "Couldn't send. It will be sent with the finished game.",
    );
  };
  // #365: worse or better with a why files a Bad Bot! / Good Bot! report, as the in-game buttons
  // do: the record (with the rating) uploads, the marked move being the bot's first main-phase
  // move, so the report's position is the Classroom position.
  const classroomMove =
    stage?.kind === "compare" && local.session
      ? botMoveAt(local.session, stage.entry.actionIndex)
      : null;
  const sendClassroomReport = async (
    rating: "worse" | "better",
    reporter: string,
    text: string,
    move: BotMoveRef | null,
    community: CommunityPost,
  ) => {
    if (!move || stage?.kind !== "compare") return;
    remember(reporter);
    setClassroomReport(null);
    const next = rateClassroom(rating, text, {
      kind: rating === "worse" ? "bad" : "good",
      actionIndex: move.actionIndex,
      label: `${move.label} (${move.when})`,
      text,
      reporter,
      at: new Date().toISOString(),
      community,
      classroomTurn: stage.index,
    });
    if (!next) return;
    setNote("Sending…");
    setNote(
      (await uploadRecord(next))
        ? "Thanks, sent."
        : "Couldn't send. It will be sent with the finished game.",
    );
  };
  const settingsPanel = (
    <>
      <details className={styles.settings}>
        <summary data-testid="settings">
          Settings
          {/* #134: on the bar, so the dot shows with Settings closed and the open panel keeps its height. */}
          <WhatsNew className={styles.settingsWhatsNew} />
          {/* Paul, Dec 20: the rules panel (and its card tips) without rule numbers in the log. */}
          <button
            type="button"
            className={styles.settingsRules}
            data-testid="open-rules"
            onClick={(e) => {
              // On the Settings bar: don't open or close Settings too.
              e.preventDefault();
              setRulesAt("");
            }}
          >
            Rules
          </button>
        </summary>
        <div className={styles.settingsPanel}>
          {/* #150: who's signed in, and Sign out (nothing without accounts). */}
          <PlayerBadge className={styles.settingsPlayer} />
          <label>
            Bot delay{" "}
            <input
              type="range"
              min={0}
              max={3000}
              step={100}
              data-testid="setting-bot-delay"
              value={settings.botDelay}
              onChange={(e) =>
                updateSettings({ botDelay: Number(e.target.value) })
              }
            />{" "}
            {settings.botDelay} ms
          </label>
          <label>
            <input
              type="checkbox"
              data-testid="setting-announce"
              checked={settings.announceBotPlays}
              onChange={(e) => {
                updateSettings({ announceBotPlays: e.target.checked });
                if (!e.target.checked) setAnnouncements([]);
              }}
            />{" "}
            Announce bot plays
          </label>
          {settings.announceBotPlays && (
            <label>
              Pace{" "}
              <input
                type="range"
                min={0}
                max={PACE_CONFIRM}
                step={1}
                data-testid="setting-announce-pace"
                value={settings.announcePace}
                onChange={(e) =>
                  updateSettings({ announcePace: Number(e.target.value) })
                }
              />{" "}
              <span data-testid="announce-pace-label">
                {paceLabel(settings.announcePace)}
              </span>
            </label>
          )}
          <label>
            <input
              type="checkbox"
              data-testid="setting-sound"
              checked={settings.sound}
              onChange={(e) => updateSettings({ sound: e.target.checked })}
            />{" "}
            Sound [M]
          </label>
          <label>
            Volume{" "}
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              data-testid="setting-volume"
              value={settings.volume}
              disabled={!settings.sound}
              onChange={(e) =>
                updateSettings({ volume: Number(e.target.value) })
              }
            />{" "}
            {settings.volume}%
          </label>
          <label>
            <input
              type="checkbox"
              data-testid="setting-rules"
              checked={settings.showRules}
              onChange={(e) => updateSettings({ showRules: e.target.checked })}
            />{" "}
            Show rule numbers in the log
          </label>
          <label>
            <input
              type="checkbox"
              data-testid="setting-show-undone"
              checked={settings.showUndone}
              onChange={(e) => updateSettings({ showUndone: e.target.checked })}
            />{" "}
            Show undone actions
          </label>
          {goldfish && (
            <label>
              <input
                type="checkbox"
                data-testid="setting-goldfish-cover"
                checked={settings.goldfishCover}
                onChange={(e) =>
                  updateSettings({ goldfishCover: e.target.checked })
                }
              />{" "}
              Cover the board between players
            </label>
          )}
          {/* #355: two short settings share a row, so the column still fits at 1440 × 900. */}
          <div className={styles.settingsPair}>
            <label>
              <input
                type="checkbox"
                data-testid="setting-invade-arrow"
                checked={settings.invadeArrow}
                onChange={(e) =>
                  updateSettings({ invadeArrow: e.target.checked })
                }
              />{" "}
              Invade arrow
            </label>
            <label>
              <input
                type="checkbox"
                data-testid="setting-confirm-moves"
                checked={settings.confirmMoves}
                onChange={(e) =>
                  updateSettings({ confirmMoves: e.target.checked })
                }
              />{" "}
              Confirm moves
            </label>
          </div>
          <label>
            <input
              type="checkbox"
              data-testid="setting-hover-preview"
              checked={settings.hoverPreview}
              onChange={(e) =>
                updateSettings({ hoverPreview: e.target.checked })
              }
            />{" "}
            Card preview on hover
          </label>
          <label>
            <input
              type="checkbox"
              data-testid="setting-expanded-hand"
              checked={settings.expandedHand}
              onChange={(e) =>
                updateSettings({ expandedHand: e.target.checked })
              }
            />{" "}
            Expanded hand on H
          </label>
          <label>
            Theme{" "}
            <select
              data-testid="setting-theme"
              value={settings.theme}
              onChange={(e) =>
                updateSettings({ theme: e.target.value as Theme })
              }
            >
              {THEMES.map((theme) => (
                <option key={theme} value={theme}>
                  {THEME_NAMES[theme]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Animation speed{" "}
            <select
              data-testid="setting-animation"
              value={settings.animation}
              onChange={(e) =>
                updateSettings({ animation: e.target.value as AnimationSpeed })
              }
            >
              <option value="off">Off</option>
              <option value="normal">Normal</option>
              <option value="fast">Fast</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              data-testid="setting-turn-glow"
              checked={settings.turnGlow}
              onChange={(e) => updateSettings({ turnGlow: e.target.checked })}
            />{" "}
            Turn glow
          </label>
          <label>
            <input
              type="checkbox"
              data-testid="setting-combo-callouts"
              checked={settings.comboCallouts}
              onChange={(e) =>
                updateSettings({ comboCallouts: e.target.checked })
              }
            />{" "}
            Combo callouts
          </label>
          <fieldset
            className={styles.matSettings}
            data-testid="mat-settings"
            data-mat-stored={customMat.stored ? "true" : "false"}
          >
            <legend>Mat image</legend>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              data-testid="mat-upload"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) customMat.upload(file);
                e.target.value = "";
              }}
            />
            <div className={styles.muted}>
              PNG, JPG or WebP, up to {MAT_MAX_BYTES / 1024 / 1024} MB.
            </div>
            {customMat.error && (
              <div className={styles.error} data-testid="mat-error">
                {customMat.error}
              </div>
            )}
            {customMat.mat && (
              <>
                {(
                  [
                    ["scale", "Scale", 25, 300],
                    ["x", "X position", 0, 100],
                    ["y", "Y position", 0, 100],
                  ] as const
                ).map(([key, label, min, max]) => (
                  <label key={key}>
                    {label}{" "}
                    <input
                      type="range"
                      min={min}
                      max={max}
                      data-testid={`mat-${key}`}
                      value={customMat.mat?.[key] ?? 0}
                      onChange={(e) =>
                        customMat.adjust({ [key]: Number(e.target.value) })
                      }
                    />{" "}
                    {customMat.mat?.[key]}%
                  </label>
                ))}
                <button
                  type="button"
                  className={styles.button}
                  data-testid="mat-reset"
                  onClick={customMat.reset}
                >
                  Reset to default
                </button>
              </>
            )}
          </fieldset>
          <div className={styles.muted}>Press ? for the shortcut list.</div>
        </div>
      </details>
      {/* M13b: the Test Site panel (Bad Bot!, Report bug, Test settings), only while the server
        says the Test Site is on. During the First / Second pick no game record exists yet, so its
        buttons wait; the opponent's hand can be turned on already. */}
      {testSite && (
        <TestSitePanel
          settings={settings}
          updateSettings={updateSettings}
          badBotReady={!pending && !inSandbox && badBotMove !== null}
          botButtons={!online && !goldfish}
          onBadBot={() => setReporting("badBot")}
          onGoodBot={() => setReporting("goodBot")}
          reportReady={!pending && !inSandbox}
          onReportBug={() => setReporting("bug")}
          onIdea={() => setReporting("idea")}
          note={note}
          canShowHand={
            PLAYER_IDS.some((id) => session.seats[id].kind === "human") &&
            PLAYER_IDS.some((id) => session.seats[id].kind === "bot")
          }
          showHand={showHand}
          onShowHand={onShowHand}
        />
      )}
    </>
  );
  const handCards =
    model.view.players.find((p) => p.id === model.bottom)?.hand.cards ?? [];

  const manualCards = [...visibleCards(model).values()].map((card) => ({
    card,
    label: `${card.owner}: ${state.cards[card.cardId]?.name ?? card.cardId}`,
  }));
  // M5h #18: the bottom player's deck first, then the other; a bot's side adds its level.
  const fightSide = (id: PlayerId | undefined): FightSide => {
    const seat = id ? session.seats[id] : undefined;
    return {
      deck: id ? session.record.deckNames?.[id] : undefined,
      bot:
        seat?.kind === "bot"
          ? `Bot (${difficultyName(seat.difficulty)})`
          : undefined,
    };
  };
  const fightCard = (
    <FightCard
      you={fightSide(model.bottom as PlayerId)}
      opp={fightSide(PLAYER_IDS.find((id) => id !== model.bottom))}
    />
  );
  return (
    <HoverPreviewContext.Provider value={settings.hoverPreview}>
      {/* A collapsed log frees its column, so --card-h recomputes on this wrapper (M5f). */}
      <div
        className={`gojisim${settings.logCollapsed ? " log-collapsed" : ""}`}
        // The record's flags that keep a game out of statistics (M11), for tests and bug reports.
        data-first-pick-peeked={
          session.record.firstPickPeeked ? "true" : undefined
        }
        data-show-opponent-hand={
          session.record.showOpponentHand ? "true" : undefined
        }
        // #365: a Kaiju Classroom game, and where its bot turn stands.
        data-classroom={realSession?.record.classroom ? "true" : undefined}
        data-classroom-stage={
          inSandbox ? "sandbox" : stage ? stage.kind : undefined
        }
      >
        <BoardView
          // Paul, Nov 10: the header is a block over the left panel, not a bar over the board.
          // #211: home asks first while the game is on; once it's over it just goes.
          header={
            <ThemeHeader
              block
              onHome={() => {
                if (result !== null) return true;
                setLeaving(true);
                return false;
              }}
            />
          }
          model={model}
          prompt={prompt}
          advisor={
            online && onlineAdvisor?.allowed ? (
              <section data-testid="online-advisor">
                <label>
                  <input
                    type="checkbox"
                    data-testid="online-advisor-toggle"
                    checked={onlineAdvisor.you}
                    onChange={(e) => online.setAdvisor(e.target.checked)}
                  />{" "}
                  My Advisor{" "}
                  <span className={styles.muted}>
                    ({opponentName} sees when it&apos;s on)
                  </span>
                </label>
                {onlineAdvisorOn && online.message?.model && (
                  <AdvisorPanel
                    advice={onlineAdvice}
                    thinking={onlineAdvising}
                    labelOf={(a) =>
                      actionLabel(
                        (online.game?.session.states.at(-1) ??
                          null) as GameState,
                        a,
                      )
                    }
                    answered={
                      onlineAnswers.find(
                        (a) => a.actionIndex === onlineAdvice?.actionIndex,
                      ) ?? null
                    }
                    turnPlan={null}
                    turnAnswers={onlineAnswers.filter(
                      (a) => a.turn === onlineAdvice?.turn,
                    )}
                    onAnswer={(answer, reason, note, community) => {
                      if (!onlineAdvice) return;
                      const state = online.game?.session.states.at(
                        -1,
                      ) as GameState;
                      const entry = adviceEntry(
                        onlineAdvice,
                        (a) => actionLabel(state, a),
                        answer,
                        reason,
                        note,
                        community,
                      );
                      void online.answerAdvice(entry).then((saved) => {
                        if (saved)
                          setOnlineAnswers((list) => [
                            ...list.filter(
                              (a) => a.actionIndex !== entry.actionIndex,
                            ),
                            entry,
                          ]);
                      });
                    }}
                  />
                )}
              </section>
            ) : !advisorOn &&
              testSite &&
              settings.showBotThinking &&
              local.session ? (
              <BotThinking
                decision={local.botDecisions.at(-1) ?? null}
                labelOf={(a, d) =>
                  actionLabel(
                    local.session?.states[d.actionIndex] as GameState,
                    a,
                  )
                }
              />
            ) : advisorOn && advisorState ? (
              <AdvisorPanel
                advice={advice}
                thinking={advising}
                labelOf={(a) => actionLabel(advisorState, a)}
                answered={
                  adviceAnswers.find(
                    (a) => a.actionIndex === advice?.actionIndex,
                  ) ?? null
                }
                turnAnswers={adviceAnswers.filter(
                  (a) =>
                    a.turn === advisorState.turn && a.player === advisorPlayer,
                )}
                turnPlan={turnPlan?.steps ?? null}
                onAnswer={answerAdvice}
              />
            ) : null
          }
          matBanner={
            xilien ? (
              <div
                className={styles.xilienBanner}
                data-testid="xilien-banner"
                aria-live="polite"
              >
                <div className={styles.xilienTitle}>XILIEN CONTROL</div>
                <div className={styles.xilienLine}>
                  You are playing as the bot
                </div>
              </div>
            ) : null
          }
          beside={
            zoneInPrompt && viewing === null ? (
              // #357: the card being placed sits in a tray; it plays onto the mat like a hand card.
              <ZoneTray
                key={choice?.id}
                state={state}
                heading={choiceHeading(state, name)}
                source={choiceSource(state)}
                actions={actions}
                placing={placing}
                onAction={takeMove}
                onUndo={undoable ? undo : undefined}
              />
            ) : null
          }
          actions={locked ? [] : actions}
          locked={locked}
          onAction={takeMove}
          labelOf={(action) => actionLabel(state, action)}
          zoneChoice={viewing === null ? zoneChoice : new Map()}
          placing={viewing === null && zoneInPrompt ? placing : undefined}
          picked={viewing === null ? picked : new Map()}
          highlight={
            viewing !== null
              ? new Set()
              : confirming === "move" && pendingMove
                ? landing(state, pendingMove)
                : (botMove?.highlight ?? new Set())
          }
          name={name}
          settings={settingsPanel}
          step={viewing === null ? session.position : null}
          animation={settings.animation}
          onAnimating={setAnimating}
          onSlamImpact={() => sounds.current.playCues(slamCues(0))}
          turnGlow={settings.turnGlow}
          picking={pending !== null}
          invadeArrow={settings.invadeArrow}
          mat={customMat.view}
          deckWarnings={deckWarnings}
          log={
            <BattleLog
              lines={shownLines}
              viewer={liveBottom ?? undefined}
              onRule={setRulesAt}
              viewing={viewing}
              showRules={settings.showRules}
              onSelect={(position) =>
                setHistoryAt(
                  position >= session.states.length - 1 ? null : position,
                )
              }
            />
          }
          fightCard={fightCard}
          logCollapsed={settings.logCollapsed}
          onToggleLog={() =>
            updateSettings({ logCollapsed: !settings.logCollapsed })
          }
        />
        {viewing !== null && (
          <div className={styles.historyBanner} data-testid="history-banner">
            <span>History: turn {shown.turn}, read-only.</span>
            <button
              type="button"
              className={`${styles.button} ${styles.backToLive}`}
              data-testid="history-back-to-live"
              onClick={() => setHistoryAt(null)}
            >
              Back to live
            </button>
          </div>
        )}
        {overlay === "hand" && (
          // Read-only (Paul's rule): clicking a card here does nothing; H or Esc closes it.
          <div
            className={`${styles.modalBackdrop} ${styles.expandedBackdrop}`}
            data-testid="expanded-hand"
          >
            <div className={styles.expandedHand}>
              {handCards.map((card) => {
                const data = model.view.cards[card.cardId];
                // Strategy cards turn 90° clockwise here too (M5e).
                const rotated = data?.type === "Strategy";
                return (
                  <div
                    key={card.instanceId}
                    className={`${styles.expandedCard}${rotated ? ` ${styles.rotated}` : ""}`}
                    data-testid="expanded-card"
                    data-rotated={rotated ? "true" : undefined}
                    data-card-id={data?.id}
                  >
                    <div className={styles.cardFallback}>{data?.name}</div>
                    <img
                      className={styles.cardImage}
                      src={cardImage(card.cardId, "full")}
                      alt={data?.name ?? ""}
                      draggable={false}
                      onError={(e) => {
                        // Missing image: show the name instead.
                        e.currentTarget.style.visibility = "hidden";
                        const fallback = e.currentTarget
                          .previousElementSibling as HTMLElement | null;
                        if (fallback) fallback.style.visibility = "visible";
                      }}
                    />
                  </div>
                );
              })}
            </div>
            <div className={styles.muted}>H or Esc closes the hand.</div>
          </div>
        )}
        {overlay === "shortcuts" && (
          // Paul, Nov 16: a floating window (? or Esc closes it; no backdrop to click).
          <FloatingWindow
            title="Keyboard shortcuts"
            tabLabel="Keyboard shortcuts"
            testId="shortcut-list"
          >
            <table className={styles.shortcuts}>
              <tbody>
                {SHORTCUTS.map(([key, what]) => (
                  <tr key={key}>
                    <td>
                      <kbd>{key}</kbd>
                    </td>
                    <td>{what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </FloatingWindow>
        )}
        {pending && (
          <FirstPick
            seed={pending.seed}
            picker={pending.picker}
            firstCard={pending.firstCard}
            canPeek={pending.matchMode === "casual"}
            build={(card, peeked) =>
              build(pending, pending.picker, card, peeked)
            }
            onStart={(next) => {
              setPending(null);
              game.startSession(next, true);
            }}
          />
        )}
        {search && !animating && (
          <SearchModal
            key={search.seq}
            result={search}
            cards={state.cards}
            model={model}
            onConfirm={() => setSearches((queue) => queue.slice(1))}
          />
        )}
        {showModal &&
          choice?.kind !== "zone" &&
          !(search && !animating) &&
          !callout && (
            <ChoiceModal
              key={choice?.id}
              state={state}
              heading={choiceHeading(state, name)}
              source={choiceSource(state)}
              actions={actions}
              manualCards={manualCards}
              onAction={takeMove}
              labelOf={(action) => actionLabel(state, action)}
              model={model}
              onConfirmPicks={(ids, done) =>
                choice && game.takeChoices(choice.player as PlayerId, ids, done)
              }
              onUndo={undoable ? undo : undefined}
            />
          )}
        {callout &&
          comboOf(callout) &&
          !animating &&
          !announcing &&
          !(search && !animating) && (
            <ComboModal
              key={`${callout.actionIndex}-${callout.comboId}-${callout.player}`}
              combo={comboOf(callout) as Combo}
              who={comboWho(callout.player)}
              cards={callout.cards.map((n) => cardByNumber(state, n))}
              model={model}
              shake={settings.animation !== "off"}
              onClose={closeCallout}
            />
          )}
        {gameOver &&
          !gameOver.closed &&
          viewing === null &&
          !animating &&
          !announcing &&
          !callout && (
            // Paul, Nov 16: a floating window like the others (dragged, Hide, the board in view).
            <FloatingWindow
              title={
                <span data-testid="game-over-heading">
                  {outcomeHeading(gameOver.key)}
                </span>
              }
              tabLabel={outcomeHeading(gameOver.key)}
              testId="game-over-modal"
            >
              <p data-testid="game-over-line" data-outcome={gameOver.key}>
                {gameOver.line}
              </p>
              <div className={styles.modalButtons}>
                {lastSetup.current && (
                  <button
                    type="button"
                    className={`${styles.button} ${styles.passButton}`}
                    data-testid="rematch"
                    data-primary
                    onClick={rematch}
                  >
                    Rematch
                  </button>
                )}
                <button
                  type="button"
                  className={styles.button}
                  data-testid="download-log"
                  onClick={downloadLog}
                >
                  Download game log
                </button>
                <button
                  type="button"
                  className={styles.button}
                  data-testid="return-home"
                  onClick={returnHome}
                >
                  Return to Home
                </button>
                <button
                  type="button"
                  className={styles.button}
                  data-testid="game-over-close"
                  onClick={closeGameOver}
                >
                  Close [Space]
                </button>
              </div>
            </FloatingWindow>
          )}
        {(reporting === "badBot" || reporting === "goodBot") && badBotMove && (
          <ReportModal
            key={reporting}
            kind={reporting}
            moves={botMoves}
            name={settings.reporterName}
            sharingOff={!settings.shareGames}
            onSubmit={(reporter, text, move, community) =>
              void sendFeedback(
                reporting === "goodBot" ? "good" : "bad",
                reporter,
                text,
                move,
                community,
              )
            }
            onCancel={() => setReporting(null)}
            onReportBug={() => setReporting("bug")}
          />
        )}
        {reporting === "idea" && (
          <ReportModal
            kind="idea"
            name={settings.reporterName}
            sharingOff={!settings.shareGames}
            onSubmit={(reporter, text) => void sendIdea(reporter, text)}
            onCancel={() => setReporting(null)}
          />
        )}
        {reporting === "bug" && (
          <ReportModal
            kind="bug"
            name={settings.reporterName}
            sharingOff={!settings.shareGames}
            onSubmit={(reporter, text, _move, community) =>
              void sendBugReport(reporter, text, community)
            }
            onCancel={() => setReporting(null)}
          />
        )}
        {stage?.kind === "compare" &&
          !stage.same &&
          classroomReport === null &&
          local.session && (
            <ClassroomCompare
              key={stage.index}
              playerMoves={stage.entry.playerLabels}
              botMoves={botTurnLabels(local.session, stage)}
              botDecisions={local.botDecisions.filter(
                (d) =>
                  d.player === stage.entry.player &&
                  d.actionIndex >= stage.entry.actionIndex &&
                  d.actionIndex <= stage.botEnd.index,
              )}
              labelOf={(a, d) =>
                actionLabel(
                  local.session?.states[d.actionIndex] as GameState,
                  a,
                )
              }
              differences={stage.differences.map(differenceName)}
              canReport={
                testSite && settings.shareGames && classroomMove !== null
              }
              onRate={(rating, reason) => rateClassroom(rating, reason)}
              onReport={setClassroomReport}
            />
          )}
        {classroomReport && classroomMove && (
          <ReportModal
            key={`classroom-${classroomReport}`}
            kind={classroomReport === "worse" ? "badBot" : "goodBot"}
            moves={[classroomMove]}
            name={settings.reporterName}
            onSubmit={(reporter, text, move, community) =>
              void sendClassroomReport(
                classroomReport,
                reporter,
                text,
                move,
                community,
              )
            }
            onCancel={() => setClassroomReport(null)}
          />
        )}
        {stage?.kind === "compare" && stage.same && (
          <ClassroomSame
            key={stage.index}
            onContinue={() => rateClassroom("same")}
          />
        )}
        {leaving && (
          <LeaveGameModal
            onStay={() => setLeaving(false)}
            onLeave={() => window.location.assign("/")}
          />
        )}
        {rulesAt !== null && (
          <RulesPanel at={rulesAt} onClose={() => setRulesAt(null)} />
        )}
        {coveredFor && (
          // #664: the pass screen between players (Goldfish with the cover on).
          <div
            className={styles.goldfishCover}
            data-testid="goldfish-cover"
            role="dialog"
            aria-label={`Pass the device to ${coveredFor}`}
          >
            <p>Pass the device to {coveredFor}.</p>
            <button
              type="button"
              data-primary
              data-testid="goldfish-cover-ok"
              onClick={() => setCoveredFor(null)}
            >
              I&apos;m {coveredFor}: show my board
            </button>
          </div>
        )}
        {crashToast && (
          <div className={styles.toast} data-testid="crash-toast" role="status">
            {CRASH_TOAST}
          </div>
        )}
        {botMove && !settings.announceBotPlays && (
          <div className={styles.toast} data-testid="bot-toast">
            {botMove.text}
          </div>
        )}
        {settings.announceBotPlays && (
          // Always in the page while the setting is on, so screen readers follow it (polite).
          <div
            className={styles.announceRegion}
            aria-live="polite"
            data-testid="bot-announcement-region"
          >
            {announcement && (
              <div
                key={announcement.id}
                className={styles.announce}
                data-testid="bot-announcement"
              >
                <span>{announcement.text}</span>
                {announcement.ms === null && (
                  <button
                    type="button"
                    className={styles.button}
                    data-testid="announce-ok"
                    onClick={dismissAnnouncement}
                  >
                    OK [Space]
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {confirming && (
          <div
            className={`${styles.modalBackdrop} ${styles.confirmBackdrop}`}
            data-testid="confirm-dialog"
          >
            <div className={styles.modal}>
              <div className={styles.modalHeading}>
                {confirming === "move" && pendingMove
                  ? `${actionLabel(state, pendingMove)}?`
                  : confirming === "pass"
                    ? inSandbox
                      ? "End the bot's main phase and submit your turn?"
                      : "End Main and move to the Counter Phase?"
                    : confirming === "showHand"
                      ? "Show the bot's hand?"
                      : "Concede the game?"}
              </div>
              {confirming === "showHand" && (
                <p data-testid="show-hand-warning">
                  This game will be left out of your statistics, and achievement
                  progress won&apos;t count for it.
                </p>
              )}
              <div className={styles.modalButtons}>
                <button
                  type="button"
                  className={styles.button}
                  data-testid="confirm-yes"
                  onClick={confirmYes}
                >
                  {confirming === "move"
                    ? "Confirm [Enter]"
                    : confirming === "pass"
                      ? "Confirm [Space]"
                      : confirming === "showHand"
                        ? "Show hand"
                        : "Concede"}
                </button>
                <button
                  type="button"
                  className={styles.choiceButton}
                  data-testid="confirm-cancel"
                  onClick={cancelConfirm}
                >
                  Cancel [Esc]
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </HoverPreviewContext.Provider>
  );
}
