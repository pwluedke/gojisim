import { isDeepStrictEqual } from "node:util";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type BoardModel,
  boardModel,
  deckLegalityFor,
  type ClassroomAdvice,
  type GameRecord,
  type GameState,
  getLegalActions,
  KNOWLEDGE_BOUNDARIES,
  type MatchMode,
  type PlayerSetup,
  replayAll,
  type SeatId,
  startGame,
  type UndoBoundary,
  undoBoundary,
  type UndoEntry,
} from "@gojisim/engine";
import { firstPicker } from "./firstPick.js";

/*
 * A head to head game (M9a): two signed-in players, the engine on the server. This module is the
 * game's rules for the room (who may do what, and when); `socket.ts` carries the messages. It
 * changes the room in place and never sends anything: the caller sends each seat its
 * `seatMessage`, built from that seat's `getPlayerView`, so a hand, the deck order or the seed
 * never reach the other player.
 */

export const SEATS = ["P1", "P2"] as const;
/** A player gone this long lets the other claim the win (Paul: 5 minutes). */
export const CLAIM_AFTER_MS = 5 * 60_000;
/** Both players gone this long: the game is abandoned (no winner, the record is kept). */
export const ABANDON_AFTER_MS = 30 * 60_000;
/** A finished room stays this long for the game-over screen and the history view. */
export const KEEP_FINISHED_MS = 10 * 60_000;
/** The most choices one confirmed multi-card pick may send (a whole hand is far fewer). */
export const MAX_BATCH = 60;

export type Phase = "waiting" | "picking" | "playing" | "over";

/** A player in a seat, with the deck they picked. */
export interface SeatPlayer {
  playerId: string;
  name: string;
  deckName: string;
  deck: Pick<PlayerSetup, "monsterDeck" | "mainDeck">;
}

/** What is saved to disk after every change, so a restart can rebuild the room (`store.ts`). */
export interface RoomData {
  version: 1;
  gameId: string;
  createdAt: number;
  mode: MatchMode;
  seed: number;
  seats: Partial<Record<SeatId, SeatPlayer>>;
  /** Who makes the First / Second pick, once both have joined. */
  picker: SeatId | null;
  /** The game record, from the First / Second pick on. */
  record: GameRecord | null;
  /** Confirmed multi-card picks (actions `start` to `end - 1`), undone together. */
  batches: { start: number; end: number }[];
  /** A Casual undo waiting for the other player's answer: who asked. */
  undoAsk: SeatId | null;
  /** When the game ended (a result, a claim or an abandon). */
  endedAt: number | null;
  /** How long a player is gone before the other may claim the win (`CLAIM_AFTER_MS`). */
  claimAfterMs?: number;
  /** M9d: shown in the lobby's open games while it waits for a second player. */
  listed?: boolean;
  /**
   * #600: a Discord challenge's game: only these Discord accounts may take its seats (a
   * link-only game, never listed).
   */
  invited?: string[];
  /** #251: a rematch offered at game over. */
  rematch?: Rematch;
  /**
   * #478 phase 4 (Paul, Nov 18): the Advisor in a casual game against a person. The creator
   * allows it; the joiner agrees (`agreed`) or not, and only with both is it on for either.
   * Each player then turns their own Advisor on or off, and the other sees it (`on`).
   */
  advisor?: { agreed: boolean | null; on: Record<SeatId, boolean> };
}

/**
 * #251 (Paul's report, Nov 12): a rematch at game over. Either player offers it with the deck they
 * bring (theirs again, or another); the other accepts with theirs, or declines. With both decks
 * in, the server makes the new game (`gameId`), the same two players, First / Second picked again.
 */
export interface Rematch {
  /** Who offered it. */
  by: SeatId;
  /** Each seat that said yes, with the deck it brings. */
  ready: Partial<Record<SeatId, SeatPlayer>>;
  /** Who declined the last offer (either may offer again). */
  declined: SeatId | null;
  /** The new game, once both said yes. */
  gameId: string | null;
}

export interface Presence {
  connected: boolean;
  /** When `connected` last changed. */
  since: number;
}

export interface Room {
  data: RoomData;
  /** `states[i]` is the state after `i` actions (empty before the pick). */
  states: GameState[];
  presence: Record<SeatId, Presence>;
}

export type Result = { ok: true } | { ok: false; error: string };
const ok: Result = { ok: true };
const fail = (error: string): Result => ({ ok: false, error });

export const otherSeat = (seat: SeatId): SeatId =>
  seat === "P1" ? "P2" : "P1";

export function createRoom({
  gameId,
  seed,
  mode,
  creator,
  now,
  claimAfterMs,
  listed,
  advisor,
}: {
  gameId: string;
  seed: number;
  mode: MatchMode;
  creator: SeatPlayer;
  now: number;
  /** The dev server's e2e tests shorten it; the deployed server keeps 5 minutes. */
  claimAfterMs?: number;
  /** M9d: list it in the lobby (otherwise only its link joins it). */
  listed?: boolean;
  /** #478 phase 4: the creator allows the Advisor (casual games only; `advisorAllowed`). */
  advisor?: boolean;
}): Room {
  return {
    data: {
      version: 1,
      gameId,
      createdAt: now,
      mode,
      seed,
      seats: { P1: creator },
      picker: null,
      record: null,
      batches: [],
      undoAsk: null,
      endedAt: null,
      ...(claimAfterMs === undefined ? {} : { claimAfterMs }),
      ...(listed ? { listed: true } : {}),
      ...(advisor
        ? { advisor: { agreed: null, on: { P1: false, P2: false } } }
        : {}),
    },
    states: [],
    presence: {
      P1: { connected: false, since: now },
      P2: { connected: false, since: now },
    },
  };
}

/** A room from its saved data (after a restart): the states replayed, nobody connected yet. */
export function roomFromData(data: RoomData, now: number): Room {
  return {
    data,
    states: data.record ? replayAll(data.record) : [],
    presence: {
      P1: { connected: false, since: now },
      P2: { connected: false, since: now },
    },
  };
}

export function phaseOf(room: Room): Phase {
  if (room.data.endedAt !== null) return "over";
  if (!room.data.seats.P2) return "waiting";
  if (!room.data.record) return "picking";
  return "playing";
}

export function seatOf(room: Room, playerId: string): SeatId | null {
  return SEATS.find((s) => room.data.seats[s]?.playerId === playerId) ?? null;
}

const current = (room: Room) => room.states[room.states.length - 1];

/** The second player takes P2; the server then picks who makes the First / Second pick. */
export function joinRoom(
  room: Room,
  player: SeatPlayer,
  pickFirst: () => SeatId = firstPicker,
  /** #478 phase 4: in a game that allows the Advisor, whether the joiner agrees. */
  advisorAgreed = false,
): Result {
  if (seatOf(room, player.playerId)) return ok;
  if (phaseOf(room) !== "waiting") return fail("full");
  room.data.seats.P2 = player;
  room.data.picker = pickFirst();
  if (room.data.advisor) room.data.advisor.agreed = advisorAgreed;
  return ok;
}

/**
 * #478 phase 4: whether a game may be created with the Advisor allowed: casual only, never a
 * Tournament game (Paul, Nov 18: never ranked or Tournament).
 */
export function advisorAllowed(mode: MatchMode, asked: unknown): Result {
  if (asked !== true) return ok;
  return mode === "casual" ? ok : fail("advisor-not-casual");
}

/** #478 phase 4: the Advisor is usable in this game: allowed by the creator, agreed by the joiner. */
export const advisorOn = (room: Room) => room.data.advisor?.agreed === true;

/** #478 phase 4: what a player's note may hold (the app's `MAX_REPORT_LENGTH`). */
const NOTE_MAX = 1000;

/**
 * #478 phase 4 (Paul, Dec 13): `seat`'s answer to their Advisor (Agree / Right move, wrong
 * reason / Disagree), saved to the game record like a Kaiju Classroom answer. Only the fields the
 * record keeps, checked; a second answer at the same decision replaces the first. Answers the
 * saved entry.
 */
export function answerAdvice(
  room: Room,
  seat: SeatId,
  body: unknown,
): { ok: true; entry: ClassroomAdvice } | { ok: false; error: string } {
  const record = room.data.record;
  if (!advisorOn(room) || !room.data.advisor?.on[seat] || !record)
    return fail("advisor-off") as { ok: false; error: string };
  const e = (typeof body === "object" && body !== null ? body : {}) as Record<
    string,
    unknown
  >;
  const answer = e["answer"];
  const index = e["actionIndex"];
  if (
    (answer !== "agree" && answer !== "disagree" && answer !== "wrongReason") ||
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index > record.actions.length ||
    typeof e["turn"] !== "number" ||
    typeof e["pickLabel"] !== "string" ||
    typeof e["pick"] !== "object" ||
    e["pick"] === null
  )
    return fail("bad-answer") as { ok: false; error: string };
  const text = (v: unknown, max: number) =>
    typeof v === "string" ? v.slice(0, max) : "";
  const note = text(e["note"], NOTE_MAX);
  const why = text(e["why"], 2000);
  const botVersion = text(e["botVersion"], 40);
  const reasons = ["wrongCard", "wrongZone", "wrongTiming", "other"];
  const community = e["community"];
  const entry: ClassroomAdvice = {
    actionIndex: index,
    player: seat,
    turn: e["turn"],
    pick: e["pick"] as ClassroomAdvice["pick"],
    pickLabel: e["pickLabel"].slice(0, 300),
    alternatives: (Array.isArray(e["alternatives"]) ? e["alternatives"] : [])
      .slice(0, 3)
      .map((a: Record<string, unknown>) => ({
        label: String(a?.["label"] ?? "").slice(0, 300),
        visits: Number(a?.["visits"]) || 0,
        winRate: typeof a?.["winRate"] === "number" ? a["winRate"] : null,
      })),
    rules: (Array.isArray(e["rules"]) ? e["rules"] : [])
      .slice(0, 20)
      .map((r: Record<string, unknown>) => ({
        id: String(r?.["id"] ?? "").slice(0, 80),
        effect: String(r?.["effect"] ?? "").slice(0, 40),
        text: String(r?.["text"] ?? "").slice(0, 400),
      })),
    answer,
    ...(answer === "disagree" && reasons.includes(String(e["reason"]))
      ? { reason: e["reason"] as NonNullable<ClassroomAdvice["reason"]> }
      : {}),
    ...(note ? { note } : {}),
    ...(why ? { why } : {}),
    ...(answer === "disagree" &&
    (community === "named" || community === "anonymous")
      ? { community }
      : {}),
    ...(botVersion ? { botVersion } : {}),
    at: new Date().toISOString(),
  };
  record.classroomAdvice = [
    ...(record.classroomAdvice ?? []).filter(
      (a) => !(a.actionIndex === index && a.player === seat),
    ),
    entry,
  ];
  return { ok: true, entry };
}

/** #478 phase 4: `seat` turns their own Advisor on or off; the other player sees it. */
export function setAdvisor(room: Room, seat: SeatId, on: boolean): Result {
  if (!advisorOn(room) || !room.data.advisor) return fail("advisor-off");
  room.data.advisor.on[seat] = on;
  return ok;
}

export function setConnected(
  room: Room,
  seat: SeatId,
  connected: boolean,
  now: number,
): void {
  if (room.presence[seat].connected !== connected)
    room.presence[seat] = { connected, since: now };
}

/** How long `seat` has been gone, or 0 while connected. */
export function goneFor(room: Room, seat: SeatId, now: number): number {
  const p = room.presence[seat];
  return p.connected ? 0 : now - p.since;
}

/**
 * Whether `seat` may make the First / Second pick: they are the picker, or (M9c) the picker has
 * been gone 5 minutes and `seat` is here, so a gone player can't hold the game up.
 */
export function canPick(room: Room, seat: SeatId, now: number): boolean {
  if (phaseOf(room) !== "picking") return false;
  if (room.data.picker === seat) return true;
  return (
    room.presence[seat].connected &&
    goneFor(room, otherSeat(seat), now) >= claimAfter(room)
  );
}

/**
 * The picker picks one of the two face-down cards (6.3.1.4); the game starts. The card is read
 * for whoever picks (the record's `firstPick.player`).
 */
export function pickFirst(
  room: Room,
  seat: SeatId,
  card: 0 | 1,
  now = 0,
): Result {
  if (phaseOf(room) !== "picking") return fail("not-picking");
  if (!canPick(room, seat, now)) return fail("not-your-pick");
  room.data.picker = seat;
  const { P1, P2 } = room.data.seats as Record<SeatId, SeatPlayer>;
  const decks: GameRecord["decks"] = [
    { id: "P1", ...P1.deck },
    { id: "P2", ...P2.deck },
  ];
  const record: GameRecord = {
    version: 1,
    seed: room.data.seed,
    decks,
    actions: [],
    gameId: room.data.gameId,
    h2h: true,
    deckLegality: deckLegalityFor(decks, new Date(room.data.createdAt)),
    seats: {
      P1: { kind: "human", playerId: P1.playerId, playerName: P1.name },
      P2: { kind: "human", playerId: P2.playerId, playerName: P2.name },
    },
    // As in `/play`, every choice is asked, even with one option, so you see what an effect hits.
    confirmSingleOption: ["P1", "P2"],
    chooseEvolveOrder: ["P1", "P2"],
    firstPick: { player: seat, card },
    mode: room.data.mode,
    deckNames: { P1: P1.deckName, P2: P2.deckName },
    // #478 phase 4 (Paul, Dec 13): a game that allows the Advisor is left out of statistics.
    ...(room.data.advisor?.agreed
      ? { advisor: true, excludedFromAchievements: true }
      : {}),
  };
  room.data.record = record;
  room.states = [startGame(record)];
  return ok;
}

function finish(room: Room, now: number): void {
  const record = room.data.record as GameRecord;
  const result = current(room)?.result;
  room.data.endedAt = now;
  room.data.undoAsk = null;
  if (result) record.outcome = { winner: result.winner, reason: result.reason };
}

function apply(room: Room, action: Action): void {
  const record = room.data.record as GameRecord;
  const state = current(room) as GameState;
  room.states.push(advanceToDecision(applyAction(state, action)));
  record.actions.push(action);
}

/** After a move: an open undo request is answered no (the asker's action is no longer last). */
function moved(room: Room, start: number, now: number): void {
  const end = (room.data.record as GameRecord).actions.length;
  room.data.batches = room.data.batches.filter((b) => b.end <= start);
  if (end - start > 1) room.data.batches.push({ start, end });
  room.data.undoAsk = null;
  if (current(room)?.result) finish(room, now);
}

/**
 * `seat`'s move. `seq` is the number of actions the client saw, so a doubled or stale click is
 * refused. The action must equal one of `getLegalActions` for the seat; the server applies its
 * own copy, never the client's object.
 */
export function act(
  room: Room,
  seat: SeatId,
  seq: number,
  action: unknown,
  now: number,
): Result {
  if (phaseOf(room) !== "playing") return fail("not-playing");
  const record = room.data.record as GameRecord;
  if (seq !== record.actions.length) return fail("stale");
  const legal = getLegalActions(current(room) as GameState, seat).find((a) =>
    isDeepStrictEqual(a, action),
  );
  if (!legal) return fail("illegal");
  const start = record.actions.length;
  apply(room, legal);
  moved(room, start, now);
  return ok;
}

/**
 * A confirmed multi-card pick (as `/play`'s `withChoices`): one `choose` per option id, in pick
 * order, each answering the choice open at that moment (every card is its own engine choice),
 * then Done when `done` is set. A pick the engine no longer offers stops the batch; the first
 * must be legal. The actions are one batch for undo.
 */
export function pickCards(
  room: Room,
  seat: SeatId,
  seq: number,
  optionIds: unknown,
  done: boolean,
  now: number,
): Result {
  if (phaseOf(room) !== "playing") return fail("not-playing");
  const record = room.data.record as GameRecord;
  if (seq !== record.actions.length) return fail("stale");
  if (
    !Array.isArray(optionIds) ||
    optionIds.length > MAX_BATCH ||
    !optionIds.every((id) => typeof id === "string")
  )
    return fail("bad-pick");
  const start = record.actions.length;
  const pick = (optionId: string): boolean => {
    const choice = (current(room) as GameState).pendingChoice;
    if (
      !choice ||
      choice.player !== seat ||
      !choice.options.some((o) => o.id === optionId)
    )
      return false;
    apply(room, {
      type: "choose",
      player: seat,
      choiceId: choice.id,
      optionId,
    });
    return true;
  };
  for (const id of optionIds as string[]) if (!pick(id)) break;
  if (done) pick("done");
  if (record.actions.length === start) return fail("illegal");
  moved(room, start, now);
  return ok;
}

/** 1.2.3: either player may concede at any time while the game runs. */
/** #251: whether `seat` may offer or accept a rematch now: the game is over, both players were in it. */
export function canRematch(room: Room, seat: SeatId): boolean {
  return (
    phaseOf(room) === "over" &&
    !!room.data.seats.P1 &&
    !!room.data.seats.P2 &&
    !room.data.rematch?.gameId &&
    !room.data.rematch?.ready[seat]
  );
}

/**
 * #251: `seat` says yes to a rematch with `player` (its name and the deck it brings): an offer,
 * or the answer to the other player's. Both yes: `rematchPlayers` gives the new game's seats.
 */
export function offerRematch(
  room: Room,
  seat: SeatId,
  player: SeatPlayer,
): Result {
  if (!canRematch(room, seat)) return fail("no-rematch");
  const open = room.data.rematch;
  if (!open || open.declined !== null || !open.ready[otherSeat(seat)])
    room.data.rematch = {
      by: seat,
      ready: { [seat]: player },
      declined: null,
      gameId: null,
    };
  else open.ready[seat] = player;
  return ok;
}

/** #251: `seat` declines the other player's rematch offer. */
export function declineRematch(room: Room, seat: SeatId): Result {
  const open = room.data.rematch;
  if (!open || open.by === seat || open.declined !== null || open.gameId)
    return fail("no-rematch");
  open.declined = seat;
  open.ready = {};
  return ok;
}

/** #251: the new game's seats once both said yes (the same seats as this game), else `null`. */
export function rematchPlayers(room: Room): Record<SeatId, SeatPlayer> | null {
  const ready = room.data.rematch?.ready;
  return ready?.P1 && ready.P2 ? { P1: ready.P1, P2: ready.P2 } : null;
}

export function concede(room: Room, seat: SeatId, now: number): Result {
  if (phaseOf(room) !== "playing") return fail("not-playing");
  const record = room.data.record as GameRecord;
  return act(
    room,
    seat,
    record.actions.length,
    { type: "concede", player: seat },
    now,
  );
}

/** M9d: an open game as the lobby lists it: who made it, Casual or Tournament, and when. */
export interface OpenGame {
  gameId: string;
  host: string;
  mode: MatchMode;
  createdAt: number;
}

/**
 * M9d: the lobby's open games for `playerId`: listed games still waiting for a second player
 * whose creator is here, newest first, without the player's own. The decks stay hidden.
 */
export function openGames(rooms: Iterable<Room>, playerId: string): OpenGame[] {
  const open: OpenGame[] = [];
  for (const room of rooms) {
    const host = room.data.seats.P1;
    if (
      !room.data.listed ||
      phaseOf(room) !== "waiting" ||
      !host ||
      host.playerId === playerId ||
      !room.presence.P1.connected
    )
      continue;
    open.push({
      gameId: room.data.gameId,
      host: host.name,
      mode: room.data.mode,
      createdAt: room.data.createdAt,
    });
  }
  return open.sort((a, b) => b.createdAt - a.createdAt);
}

/** M9c: the creator cancels a game nobody has joined yet (the caller drops the room). */
export function canCancel(room: Room, seat: SeatId): boolean {
  return phaseOf(room) === "waiting" && seat === "P1";
}

/**
 * What a yes would take back for `seat` (decision 866): their last action, or the whole confirmed
 * pick it ended, one action at a time while each is theirs. #824 (Paul, Dec 23): online Casual
 * undo crosses a draw, search, reveal, shuffle or random result too (`KNOWLEDGE_BOUNDARIES`), and
 * `crosses` lists the ones it would cross, for the request; it still stops at an action by the
 * other player and at the end of the game (decision 247).
 */
function undoPlan(
  room: Room,
  seat: SeatId,
): { count: number; crosses: UndoBoundary[] } {
  const record = room.data.record;
  const none = { count: 0, crosses: [] };
  if (!record) return none;
  const n = record.actions.length;
  if (n === 0 || room.states.length !== n + 1) return none;
  const batch = room.data.batches.find((b) => b.end === n);
  const crosses: UndoBoundary[] = [];
  let k = n;
  do {
    const boundary = undoBoundary(
      room.states[k - 1] as GameState,
      room.states[k] as GameState,
      record.actions[k - 1] as Action,
      seat,
    );
    if (boundary !== null && !KNOWLEDGE_BOUNDARIES.has(boundary)) break;
    if (boundary !== null && !crosses.includes(boundary))
      crosses.push(boundary);
    k--;
  } while (batch && k > batch.start);
  return { count: n - k, crosses };
}

/** Whether `seat` may ask to undo: a Casual game whose last action is theirs and undoable. */
export function canAskUndo(room: Room, seat: SeatId): boolean {
  if (phaseOf(room) !== "playing" || !room.data.record) return false;
  if (room.data.mode === "tournament" || room.data.undoAsk) return false;
  return undoPlan(room, seat).count > 0;
}

/** The knowledge boundaries the open undo request would cross (#824), for both players. */
export function undoCrosses(room: Room): UndoBoundary[] {
  const asker = room.data.undoAsk;
  return asker ? undoPlan(room, asker).crosses : [];
}

/** Casual only: `seat` asks to take back their last action; the other player answers. */
export function askUndo(room: Room, seat: SeatId): Result {
  if (!canAskUndo(room, seat)) return fail("no-undo");
  room.data.undoAsk = seat;
  return ok;
}

function undoOnce(room: Room, now: number): void {
  const record = room.data.record as GameRecord;
  const n = record.actions.length - 1;
  const action = record.actions[n] as Action;
  // Kept as information, as in `/play`'s undo (M5h #10); the label is the action's kind, since
  // the server has no log wording (the record still has the whole action).
  const entry: UndoEntry = {
    player: action.player,
    at: new Date(now).toISOString(),
    index: n,
    action,
    label: action.type,
  };
  room.data.record = {
    ...record,
    actions: record.actions.slice(0, n),
    undos: [...(record.undos ?? []), entry],
    undoCount: {
      ...record.undoCount,
      [action.player]: (record.undoCount?.[action.player] ?? 0) + 1,
    },
  };
  room.states = room.states.slice(0, n + 1);
}

/**
 * The other player answers an undo request. Yes takes back the asker's last action, or the whole
 * confirmed pick it ended (`undoPlan`), crossing what a draw, search, reveal or random result
 * showed (#824); the record replays from its seed, so the same action gives the same result.
 */
export function answerUndo(
  room: Room,
  seat: SeatId,
  accept: boolean,
  now: number,
): Result {
  const asker = room.data.undoAsk;
  if (phaseOf(room) !== "playing" || asker !== otherSeat(seat))
    return fail("no-undo-asked");
  room.data.undoAsk = null;
  if (!accept) return ok;
  const { count } = undoPlan(room, asker);
  if (count === 0) return fail("no-undo");
  for (let i = 0; i < count; i++) undoOnce(room, now);
  const left = (room.data.record as GameRecord).actions.length;
  room.data.batches = room.data.batches.filter((b) => b.end <= left);
  return ok;
}

/** The room's claim time: 5 minutes, unless the dev server's tests set a shorter one. */
export const claimAfter = (room: Room) =>
  room.data.claimAfterMs ?? CLAIM_AFTER_MS;

/** Whether `seat` may claim the win: the other player has been gone 5 minutes mid-game. */
export function canClaim(room: Room, seat: SeatId, now: number): boolean {
  return (
    phaseOf(room) === "playing" &&
    room.presence[seat].connected &&
    goneFor(room, otherSeat(seat), now) >= claimAfter(room)
  );
}

/** The win by claim: the record ends with the gone player's concede (1.2.3), so it replays. */
export function claimWin(room: Room, seat: SeatId, now: number): Result {
  if (!canClaim(room, seat, now)) return fail("no-claim");
  const gone = otherSeat(seat);
  const record = room.data.record as GameRecord;
  const result = act(
    room,
    gone,
    record.actions.length,
    { type: "concede", player: gone },
    now,
  );
  if (result.ok) (room.data.record as GameRecord).h2hEnd = "claimed";
  return result;
}

/**
 * What the sweep does with a room now: `"abandon"` a game both players left 30 minutes ago
 * (`abandon` ends it), `"drop"` a finished room after 10 minutes or a game that never started
 * once everyone in it has been gone 30 minutes, else `null`.
 */
export function sweepVerdict(
  room: Room,
  now: number,
): "abandon" | "drop" | null {
  const phase = phaseOf(room);
  if (phase === "over")
    return now - (room.data.endedAt as number) >= KEEP_FINISHED_MS
      ? "drop"
      : null;
  const seated = SEATS.filter((s) => room.data.seats[s]);
  const allGone = seated.every(
    (s) => goneFor(room, s, now) >= ABANDON_AFTER_MS,
  );
  if (!allGone) return null;
  return phase === "playing" ? "abandon" : "drop";
}

/** Ends a game both players left: no winner; the record is kept, unfinished. */
export function abandon(room: Room, now: number): void {
  const record = room.data.record as GameRecord;
  record.h2hEnd = "abandoned";
  record.outcome = { winner: null, reason: "abandoned" };
  room.data.endedAt = now;
  room.data.undoAsk = null;
}

/**
 * The record's action `index` (0-based) as `seat` may know it (M9b): the other player's pick in
 * a choice hidden from `seat` (their hand, a searched deck, their next monster; the view has no
 * options) has its option id replaced by `"hidden"`, so instance ids of hidden cards never reach
 * the other player.
 */
export function actionFor(room: Room, seat: SeatId, index: number): Action {
  const action = (room.data.record as GameRecord).actions[index] as Action;
  if (action.type !== "choose" || action.player === seat) return action;
  const choice = room.states[index]?.pendingChoice;
  const hidden =
    !!choice &&
    (choice.kind === "nextMonster" || choice.private === true) &&
    choice.player !== seat;
  return hidden ? { ...action, optionId: "hidden" } : action;
}

/** One action and the seat's board after it, for the client's log, animations and history. */
export interface Step {
  /** The number of actions after this one (1 for the first action). */
  seq: number;
  action: Action;
  model: BoardModel;
}

/** The steps after the first `from` actions, as `seat` may know them (M9b). */
export function stepsFor(room: Room, seat: SeatId, from: number): Step[] {
  const record = room.data.record;
  if (!record) return [];
  const steps: Step[] = [];
  for (let i = Math.max(0, from); i < record.actions.length; i++)
    steps.push({
      seq: i + 1,
      action: actionFor(room, seat, i),
      model: boardModel(room.states[i + 1] as GameState, seat),
    });
  return steps;
}

/** Every action so far, as `seat` may know them (a rejoining client's log and history). */
export function actionsFor(room: Room, seat: SeatId): Action[] {
  const n = room.data.record?.actions.length ?? 0;
  return Array.from({ length: n }, (_, i) => actionFor(room, seat, i));
}

/** What one seat is sent after every change: only what that seat may see. */
export interface SeatMessage {
  gameId: string;
  phase: Phase;
  you: SeatId;
  mode: MatchMode;
  /** Who makes the First / Second pick (from the moment both have joined). */
  picker: SeatId | null;
  opponent: {
    name: string;
    connected: boolean;
    /** How long they have been gone, in ms (0 while connected). */
    goneMs: number;
    /** Their deck's name: `null` (shown as Mystery deck) until the game is over. */
    deckName: string | null;
  } | null;
  /** Actions so far: the `seq` the next move must carry. */
  seq: number;
  /** This seat's board (`boardModel`), from the pick on. */
  model: BoardModel | null;
  /** This seat's legal actions now (`getLegalActions`); empty when it isn't their move. */
  legal: Action[];
  undo: { asked: SeatId | null; canAsk: boolean; crosses: UndoBoundary[] };
  canClaim: boolean;
  /** M9c: this seat may make the First / Second pick now (the picker, or for a gone picker). */
  canPick: boolean;
  /**
   * How long the opponent must be gone before the claim (ms). The server sends a message only on
   * a change, so the browser counts `goneMs` up itself and offers the claim at this time.
   */
  claimAfterMs: number;
  outcome: GameRecord["outcome"] | null;
  h2hEnd: GameRecord["h2hEnd"] | null;
  /** Both players' names, and this seat's own deck name. */
  names: Record<SeatId, string | null>;
  yourDeckName: string | null;
  /**
   * #251: the rematch at game over: who offered it, whether this seat said yes, who declined,
   * and the new game once both said yes. `canOffer`: this seat may offer or accept now.
   */
  rematch: {
    by: SeatId | null;
    youReady: boolean;
    declined: SeatId | null;
    gameId: string | null;
    canOffer: boolean;
  };
  /**
   * The actions since the last message, each with the seat's board after it (M9b). Empty after
   * an undo (`seq` went down) or a (re)join; the client then asks for what it lacks.
   */
  steps: Step[];
  /**
   * #478 phase 4: the game's Advisor: `allowed` once both agreed (`null` before the joiner
   * answered), and whose is on. Missing in a game that doesn't allow it.
   */
  advisor?: { allowed: boolean | null; you: boolean; opponent: boolean };
}

export function seatMessage(
  room: Room,
  seat: SeatId,
  now: number,
  steps: Step[] = [],
): SeatMessage {
  const other = otherSeat(seat);
  const opponent = room.data.seats[other];
  const state = current(room);
  const phase = phaseOf(room);
  const record = room.data.record;
  return {
    gameId: room.data.gameId,
    phase,
    you: seat,
    mode: room.data.mode,
    picker: room.data.picker,
    opponent: opponent
      ? {
          name: opponent.name,
          connected: room.presence[other].connected,
          goneMs: goneFor(room, other, now),
          deckName: phase === "over" ? opponent.deckName : null,
        }
      : null,
    seq: record?.actions.length ?? 0,
    model: state ? boardModel(state, seat) : null,
    legal: state && phase === "playing" ? getLegalActions(state, seat) : [],
    undo: {
      asked: room.data.undoAsk,
      canAsk: canAskUndo(room, seat),
      crosses: undoCrosses(room),
    },
    canClaim: canClaim(room, seat, now),
    canPick: canPick(room, seat, now),
    claimAfterMs: claimAfter(room),
    outcome: record?.outcome ?? null,
    h2hEnd: record?.h2hEnd ?? null,
    names: {
      P1: room.data.seats.P1?.name ?? null,
      P2: room.data.seats.P2?.name ?? null,
    },
    yourDeckName: room.data.seats[seat]?.deckName ?? null,
    rematch: {
      by: room.data.rematch?.by ?? null,
      youReady: !!room.data.rematch?.ready[seat],
      declined: room.data.rematch?.declined ?? null,
      gameId: room.data.rematch?.gameId ?? null,
      canOffer: canRematch(room, seat),
    },
    steps,
    ...(room.data.advisor
      ? {
          advisor: {
            allowed: room.data.advisor.agreed,
            you: room.data.advisor.on[seat],
            opponent: room.data.advisor.on[other],
          },
        }
      : {}),
  };
}

/** The history view: `seat`'s board after `index` actions, only what the seat could see then. */
export function historyBoard(
  room: Room,
  seat: SeatId,
  index: number,
): BoardModel | null {
  const state = Number.isSafeInteger(index) ? room.states[index] : undefined;
  return state ? boardModel(state, seat) : null;
}
