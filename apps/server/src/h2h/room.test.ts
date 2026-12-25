import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import {
  type Action,
  canUndo,
  type GameRecord,
  type GameState,
  getLegalActions,
  replayAll,
  type SeatId,
  type UndoBoundary,
  undoBoundary,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { resolveDeck } from "./decks.js";
import { firstPicker } from "./firstPick.js";
import {
  ABANDON_AFTER_MS,
  act,
  actionFor,
  actionsFor,
  answerUndo,
  askUndo,
  CLAIM_AFTER_MS,
  canAskUndo,
  canCancel,
  claimWin,
  concede,
  createRoom,
  declineRematch,
  historyBoard,
  joinRoom,
  KEEP_FINISHED_MS,
  openGames,
  phaseOf,
  pickCards,
  pickFirst,
  offerRematch,
  rematchPlayers,
  type Room,
  roomFromData,
  type SeatPlayer,
  seatMessage,
  setConnected,
  stepsFor,
  sweepVerdict,
  abandon,
  advisorAllowed,
  advisorOn,
  answerAdvice,
  setAdvisor,
} from "./room.js";

const GAME_ID = "0f8b6c3e-4b7a-4c1e-9d2a-5e6f7a8b9c0d";

function starter(set: "ESD01" | "ESD02"): SeatPlayer["deck"] {
  const found = resolveDeck(
    null as unknown as DatabaseSync,
    "nobody",
    { source: "official", set },
    "tournament",
    new Date("2026-11-10"),
  );
  if (!found.ok) throw new Error(found.error);
  return found.deck;
}

const alice: SeatPlayer = {
  playerId: "alice",
  name: "Alice",
  deckName: "Alice's deck",
  deck: starter("ESD01"),
};
const bob: SeatPlayer = {
  playerId: "bob",
  name: "Bob",
  deckName: "Bob's deck",
  deck: starter("ESD02"),
};

function newRoom(mode: "casual" | "tournament" = "casual", picker = "P2") {
  const room = createRoom({
    gameId: GAME_ID,
    seed: 42,
    mode,
    creator: alice,
    now: 0,
  });
  joinRoom(room, bob, () => picker as "P1" | "P2");
  setConnected(room, "P1", true, 0);
  setConnected(room, "P2", true, 0);
  return room;
}

const state = (room: Room) => room.states[room.states.length - 1] as GameState;
const seq = (room: Room) => room.data.record?.actions.length ?? 0;

/** Whoever must act: the pending choice's player, else the turn player. */
function decider(room: Room): "P1" | "P2" {
  const s = state(room);
  return (s.pendingChoice?.player ?? s.turnPlayer) as "P1" | "P2";
}

/** The decider's first legal action that isn't a concede. */
function firstMove(room: Room): Action {
  const seat = decider(room);
  const move = getLegalActions(state(room), seat).find(
    (a) => a.type !== "concede",
  );
  if (!move) throw new Error("no move");
  return move;
}

/** Plays until `seat` has an undoable action of its own as the last action. */
function playUntilUndoable(room: Room, seat: "P1" | "P2"): void {
  for (let i = 0; i < 400; i++) {
    if (canAskUndo(room, seat)) return;
    expect(act(room, decider(room), seq(room), firstMove(room), i).ok).toBe(
      true,
    );
  }
  throw new Error("never undoable");
}

/** A room at a public fixture's game, up to and including action `last`. */
function roomAt(
  path: string,
  last: number,
  mode: "casual" | "tournament" = "casual",
): Room {
  const file = JSON.parse(
    readFileSync(new URL(path, import.meta.url), "utf8"),
  ) as GameRecord | { record: GameRecord };
  const full = "record" in file ? file.record : file;
  const record: GameRecord = {
    ...full,
    actions: full.actions.slice(0, last + 1),
    mode,
  };
  return roomFromData(
    {
      version: 1,
      gameId: GAME_ID,
      createdAt: 0,
      mode,
      seed: Number(record.seed),
      seats: { P1: alice, P2: bob },
      picker: "P1",
      record,
      batches: [],
      undoAsk: null,
      endedAt: null,
    },
    0,
  );
}

const WEB = "../../../web/e2e/fixtures/";
const POSITIONS = "../../../../tools/bots/positions/";

/** #824: each knowledge boundary, at an action of the player's own in a public fixture game. */
const CROSSED: [UndoBoundary, string, number, string][] = [
  [
    "draw",
    `${WEB}destroy-boosted.json`,
    8,
    "7.2.2 and 5.4.1, the next turn's draw",
  ],
  ["search", `${WEB}destroy-boosted.json`, 22, "5.8.1, a search"],
  ["reveal", `${WEB}destroy-boosted.json`, 2, "5.10.1, a reveal"],
  ["shuffle", `${WEB}undo-discard.json`, 40, "5.3.1, a shuffle"],
  [
    "random",
    `${POSITIONS}destoroyah-bonus-counter-made.json`,
    24,
    "a random result",
  ],
];

describe("head to head rooms (M9a)", () => {
  it("waits for the second player, then the picker makes the First / Second pick (6.3.1.4)", () => {
    const room = createRoom({
      gameId: GAME_ID,
      seed: 42,
      mode: "casual",
      creator: alice,
      now: 0,
    });
    expect(phaseOf(room)).toBe("waiting");
    // The creator can't take the other seat too.
    joinRoom(room, alice);
    expect(phaseOf(room)).toBe("waiting");
    joinRoom(room, bob, () => "P2");
    expect(phaseOf(room)).toBe("picking");
    expect(joinRoom(room, { ...bob, playerId: "carol" })).toEqual({
      ok: false,
      error: "full",
    });
    expect(pickFirst(room, "P1", 0)).toEqual({
      ok: false,
      error: "not-your-pick",
    });
    expect(pickFirst(room, "P2", 1)).toEqual({ ok: true });
    expect(phaseOf(room)).toBe("playing");
    expect(room.data.record?.firstPick).toEqual({ player: "P2", card: 1 });
  });

  it("the server picks the picker at random, in one function", () => {
    expect(firstPicker(() => 0)).toBe("P1");
    expect(firstPicker(() => 1)).toBe("P2");
    const seen = new Set(Array.from({ length: 40 }, () => firstPicker()));
    expect(seen).toEqual(new Set(["P1", "P2"]));
  });

  it("the record is a head to head record: both humans with their player ids, no bot seed", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    const record = room.data.record;
    expect(record?.h2h).toBe(true);
    expect(record?.seats).toEqual({
      P1: { kind: "human", playerId: "alice", playerName: "Alice" },
      P2: { kind: "human", playerId: "bob", playerName: "Bob" },
    });
    expect(record?.botSeed).toBeUndefined();
    expect(record?.mode).toBe("casual");
    expect(record?.deckNames).toEqual({ P1: "Alice's deck", P2: "Bob's deck" });
  });

  it("each seat's message holds only that seat's view: the other hand and both deck orders never appear", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    const s = state(room);
    for (const seat of ["P1", "P2"] as const) {
      const text = JSON.stringify(seatMessage(room, seat, 0));
      const other = s.players.find((p) => p.id !== seat);
      for (const card of other?.hand ?? [])
        expect(text).not.toContain(`"${card.instanceId}"`);
      for (const player of s.players)
        for (const card of player.deck)
          expect(text).not.toContain(`"${card.instanceId}"`);
      expect(text).not.toContain("rngState");
      expect(text).not.toContain(`"seed"`);
    }
  });

  it("only legal actions of the seat's own are taken, and a stale or doubled move is refused", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    const seat = decider(room);
    const other = seat === "P1" ? "P2" : "P1";
    const move = firstMove(room);
    expect(act(room, other, seq(room), move, 0)).toEqual({
      ok: false,
      error: "illegal",
    });
    expect(
      act(
        room,
        seat,
        seq(room),
        { type: "playBattle", player: seat, instanceId: "x", zone: 1 },
        0,
      ),
    ).toEqual({ ok: false, error: "illegal" });
    const before = seq(room);
    expect(act(room, seat, before, move, 0)).toEqual({ ok: true });
    expect(act(room, seat, before, move, 0)).toEqual({
      ok: false,
      error: "stale",
    });
    expect(seq(room)).toBe(before + 1);
  });

  it("a concede ends the game for the other player (1.2.3), and the record replays to it", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    expect(concede(room, "P1", 5).ok).toBe(true);
    expect(phaseOf(room)).toBe("over");
    expect(room.data.record?.outcome?.winner).toBe("P2");
    const record = room.data.record;
    if (!record) throw new Error("no record");
    expect(replayAll(record).at(-1)?.result?.winner).toBe("P2");
    // The opponent's deck name shows once the game is over.
    expect(seatMessage(room, "P1", 5).opponent?.deckName).toBe("Bob's deck");
  });

  it("the opponent's deck reads as Mystery deck (null) while the game goes on (Q42)", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    expect(seatMessage(room, "P1", 0).opponent).toMatchObject({
      name: "Bob",
      deckName: null,
    });
  });

  it("plays a whole game to a rules result, every move checked", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    for (let i = 0; i < 4000 && phaseOf(room) === "playing"; i++)
      expect(act(room, decider(room), seq(room), firstMove(room), i).ok).toBe(
        true,
      );
    expect(phaseOf(room)).toBe("over");
    expect(room.data.record?.outcome?.reason).not.toBe("concede");
  });

  it("Casual undo needs the other player's yes; a no keeps the move", () => {
    const room = newRoom("casual");
    pickFirst(room, room.data.picker ?? "P1", 0);
    playUntilUndoable(room, "P1");
    const before = seq(room);
    expect(askUndo(room, "P1").ok).toBe(true);
    expect(seatMessage(room, "P2", 0).undo.asked).toBe("P1");
    // The asker can't answer their own request.
    expect(answerUndo(room, "P1", true, 0).ok).toBe(false);
    expect(answerUndo(room, "P2", false, 0).ok).toBe(true);
    expect(seq(room)).toBe(before);
    expect(askUndo(room, "P1").ok).toBe(true);
    expect(answerUndo(room, "P2", true, 9).ok).toBe(true);
    expect(seq(room)).toBe(before - 1);
    expect(room.data.record?.undoCount).toEqual({ P1: 1 });
    expect(room.states).toHaveLength(seq(room) + 1);
  });

  it("a move answers an open undo request with no", () => {
    const room = newRoom("casual");
    pickFirst(room, room.data.picker ?? "P1", 0);
    playUntilUndoable(room, "P1");
    askUndo(room, "P1");
    act(room, decider(room), seq(room), firstMove(room), 0);
    expect(room.data.undoAsk).toBeNull();
  });

  it("Tournament games have no undo", () => {
    const room = newRoom("tournament");
    pickFirst(room, room.data.picker ?? "P1", 0);
    for (let i = 0; i < 30; i++)
      act(room, decider(room), seq(room), firstMove(room), i);
    expect(canAskUndo(room, "P1")).toBe(false);
    expect(canAskUndo(room, "P2")).toBe(false);
    expect(askUndo(room, "P1")).toEqual({ ok: false, error: "no-undo" });
  });

  it("a confirmed multi-card pick (discarding down, 5.7.2) is one move and one undo", () => {
    // The web's fixture where P1 discards down to hand size during the other player's turn.
    const fixture = JSON.parse(
      readFileSync(
        new URL(
          "../../../web/e2e/fixtures/discard-bot-turn.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as GameRecord & { position?: number };
    const record: GameRecord = {
      ...fixture,
      actions: fixture.actions.slice(
        0,
        fixture.position ?? fixture.actions.length,
      ),
      mode: "casual",
    };
    const room = roomFromData(
      {
        version: 1,
        gameId: GAME_ID,
        createdAt: 0,
        mode: "casual",
        seed: Number(record.seed),
        seats: { P1: alice, P2: bob },
        picker: "P1",
        record,
        batches: [],
        undoAsk: null,
        endedAt: null,
      },
      0,
    );
    const choice = state(room).pendingChoice;
    expect(choice?.player).toBe("P1");
    const ids = (choice?.options ?? [])
      .map((o) => o.id)
      .filter((id) => id !== "done")
      .slice(0, 2);
    expect(ids).toHaveLength(2);
    const before = seq(room);
    expect(pickCards(room, "P1", before, ids, false, 0).ok).toBe(true);
    expect(seq(room)).toBe(before + 2);
    expect(room.data.batches).toEqual([{ start: before, end: before + 2 }]);
    expect(askUndo(room, "P1").ok).toBe(true);
    expect(answerUndo(room, "P2", true, 0).ok).toBe(true);
    expect(seq(room)).toBe(before);
    expect(room.data.batches).toEqual([]);
  });

  describe("#824 (Paul, Dec 23): online Casual undo crosses what a draw, search, reveal or random result showed", () => {
    for (const [boundary, path, last, rule] of CROSSED) {
      it(`${boundary} (${rule}): the request says so; a no keeps the move, a yes takes it back, and the same action gives the same result again`, () => {
        const room = roomAt(path, last);
        const asker = room.data.record?.actions[last]?.player as SeatId;
        const other = asker === "P1" ? "P2" : "P1";
        const after = state(room);
        // The engine's own check (and so `/play`) still stops there.
        expect(
          undoBoundary(
            room.states[last] as GameState,
            after,
            room.data.record?.actions[last] as Action,
            asker,
          ),
        ).toBe(boundary);
        expect(
          canUndo(room.data.record as GameRecord, room.states, asker),
        ).toBe(false);
        expect(canAskUndo(room, asker)).toBe(true);
        expect(canAskUndo(room, other)).toBe(false);
        expect(askUndo(room, asker).ok).toBe(true);
        for (const seat of ["P1", "P2"] as const)
          expect(seatMessage(room, seat, 0).undo.crosses).toEqual([boundary]);
        expect(answerUndo(room, other, false, 0).ok).toBe(true);
        expect(seq(room)).toBe(last + 1);
        expect(seatMessage(room, other, 0).undo.crosses).toEqual([]);
        expect(askUndo(room, asker).ok).toBe(true);
        expect(answerUndo(room, other, true, 0).ok).toBe(true);
        expect(seq(room)).toBe(last);
        expect(room.data.record?.undoCount).toEqual({ [asker]: 1 });
        // The record replays from its seed: the same action makes the same state.
        const action = room.data.record?.undos?.at(-1)?.action as Action;
        expect(act(room, asker, last, action, 0).ok).toBe(true);
        expect(state(room)).toEqual(after);
      });
    }

    it("the pass that ended a turn (7.3.2), after the other player's start-phase draw (7.2.2): asked back while it's their decision; a yes returns to the passer's turn", () => {
      const room = newRoom("casual");
      pickFirst(room, room.data.picker ?? "P1", 0);
      let passer: SeatId | null = null;
      for (let i = 0; i < 400 && !passer; i++) {
        const seat = decider(room);
        const s = state(room);
        const pass = getLegalActions(s, seat).find((a) => a.type === "pass");
        const move = s.turnPlayer === seat && pass ? pass : firstMove(room);
        expect(act(room, seat, seq(room), move, i).ok).toBe(true);
        const after = state(room);
        if (
          move.type === "pass" &&
          after.turnPlayer !== s.turnPlayer &&
          after.turn > s.turn
        )
          passer = seat;
      }
      if (!passer) throw new Error("no turn-ending pass");
      const other = passer === "P1" ? "P2" : "P1";
      const before = room.states[seq(room) - 1] as GameState;
      const after = state(room);
      expect(after.log.slice(before.log.length).map((e) => e.type)).toContain(
        "draw",
      );
      // It's the other player's decision, and the passer may still ask.
      expect(decider(room)).toBe(other);
      expect(canAskUndo(room, passer)).toBe(true);
      expect(askUndo(room, passer).ok).toBe(true);
      expect(seatMessage(room, other, 0).undo.crosses).toContain("draw");
      expect(answerUndo(room, other, true, 0).ok).toBe(true);
      expect(state(room).turnPlayer).toBe(passer);
      expect(state(room).turn).toBe(before.turn);
      expect(decider(room)).toBe(passer);
    });

    it("once the other player has taken an action of their own, the passer can't ask", () => {
      const room = roomAt(`${WEB}destroy-boosted.json`, 9);
      const actions = room.data.record?.actions ?? [];
      const last = actions[9]?.player as SeatId;
      expect(actions[8]?.player).not.toBe(last);
      expect(canAskUndo(room, actions[8]?.player as SeatId)).toBe(false);
    });

    it("a Tournament game still has no undo at those boundaries", () => {
      for (const [, path, last] of CROSSED) {
        const room = roomAt(path, last, "tournament");
        const asker = room.data.record?.actions[last]?.player as SeatId;
        expect(canAskUndo(room, asker)).toBe(false);
        expect(askUndo(room, asker)).toEqual({ ok: false, error: "no-undo" });
      }
    });

    it("the end of the game (decision 247, 1.2.3) still can't be undone", () => {
      const room = newRoom("casual");
      pickFirst(room, room.data.picker ?? "P1", 0);
      for (let i = 0; i < 4000 && phaseOf(room) === "playing"; i++)
        act(room, decider(room), seq(room), firstMove(room), i);
      expect(phaseOf(room)).toBe("over");
      const last = room.data.record?.actions.at(-1) as Action;
      expect(canAskUndo(room, last.player as SeatId)).toBe(false);
      expect(askUndo(room, last.player as SeatId)).toEqual({
        ok: false,
        error: "no-undo",
      });
    });

    it("only the asker's own last action: the other player can't ask to take it back", () => {
      const room = roomAt(`${WEB}destroy-boosted.json`, 8);
      const actor = room.data.record?.actions[8]?.player as SeatId;
      expect(canAskUndo(room, actor === "P1" ? "P2" : "P1")).toBe(false);
    });
  });

  it("a multi-card pick must start with a pick the engine offers", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    expect(
      pickCards(room, decider(room), seq(room), ["nope"], false, 0),
    ).toEqual({ ok: false, error: "illegal" });
    expect(pickCards(room, decider(room), seq(room), "nope", false, 0)).toEqual(
      { ok: false, error: "bad-pick" },
    );
  });

  it("a player gone 5 minutes lets the other claim the win; the record ends with the gone player's concede", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    setConnected(room, "P2", false, 1000);
    expect(claimWin(room, "P1", 1000 + CLAIM_AFTER_MS - 1).ok).toBe(false);
    expect(seatMessage(room, "P1", 1000 + CLAIM_AFTER_MS).canClaim).toBe(true);
    expect(claimWin(room, "P1", 1000 + CLAIM_AFTER_MS).ok).toBe(true);
    expect(room.data.record?.outcome?.winner).toBe("P1");
    expect(room.data.record?.h2hEnd).toBe("claimed");
    expect(room.data.record?.actions.at(-1)).toEqual({
      type: "concede",
      player: "P2",
    });
  });

  it("both gone 30 minutes: abandoned, no winner, the record kept; a finished room drops after 10 minutes", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    setConnected(room, "P1", false, 0);
    setConnected(room, "P2", false, 60_000);
    expect(sweepVerdict(room, ABANDON_AFTER_MS)).toBeNull();
    expect(sweepVerdict(room, 60_000 + ABANDON_AFTER_MS)).toBe("abandon");
    abandon(room, 60_000 + ABANDON_AFTER_MS);
    expect(room.data.record?.outcome).toEqual({
      winner: null,
      reason: "abandoned",
    });
    expect(phaseOf(room)).toBe("over");
    expect(
      sweepVerdict(room, 60_000 + ABANDON_AFTER_MS + KEEP_FINISHED_MS),
    ).toBe("drop");
  });

  it("a game that never started is dropped once everyone in it is gone 30 minutes", () => {
    const room = createRoom({
      gameId: GAME_ID,
      seed: 1,
      mode: "casual",
      creator: alice,
      now: 0,
    });
    expect(sweepVerdict(room, ABANDON_AFTER_MS)).toBe("drop");
  });

  it("the history view gets that seat's past boards only", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    for (let i = 0; i < 10; i++)
      act(room, decider(room), seq(room), firstMove(room), i);
    const past = historyBoard(room, "P1", 3);
    expect(past?.bottom).toBe("P1");
    const p2Hand =
      (room.states[3] as GameState).players.find((p) => p.id === "P2")?.hand ??
      [];
    const text = JSON.stringify(past);
    for (const card of p2Hand)
      expect(text).not.toContain(`"${card.instanceId}"`);
    expect(historyBoard(room, "P1", 99_999)).toBeNull();
    expect(historyBoard(room, "P1", Number.NaN)).toBeNull();
  });

  it("M9b: each step carries the seat's board after it, and the other player's hidden picks read hidden", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    for (let i = 0; i < 60 && phaseOf(room) === "playing"; i++)
      act(room, decider(room), seq(room), firstMove(room), i);
    const n = seq(room);
    for (const seat of ["P1", "P2"] as const) {
      const steps = stepsFor(room, seat, n - 5);
      expect(steps.map((s) => s.seq)).toEqual([n - 4, n - 3, n - 2, n - 1, n]);
      expect(steps.every((s) => s.model.bottom === seat)).toBe(true);
      const all = actionsFor(room, seat);
      expect(all).toHaveLength(n);
      room.data.record?.actions.forEach((action, i) => {
        const before = room.states[i] as GameState;
        const choice = before.pendingChoice;
        const hidden =
          action.type === "choose" &&
          action.player !== seat &&
          !!choice &&
          (choice.kind === "nextMonster" || choice.private === true);
        if (hidden) expect(all[i]).toEqual({ ...action, optionId: "hidden" });
        else expect(all[i]).toEqual(action);
      });
    }
  });

  it("M9b: a private choice's pick never reaches the other player", () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    let found = false;
    for (let i = 0; i < 2000 && phaseOf(room) === "playing" && !found; i++) {
      const choice = state(room).pendingChoice;
      const move = firstMove(room);
      const at = seq(room);
      act(room, decider(room), at, move, i);
      if (
        move.type === "choose" &&
        choice &&
        (choice.private || choice.kind === "nextMonster")
      ) {
        const other = choice.player === "P1" ? "P2" : "P1";
        expect(actionFor(room, other, at)).toMatchObject({
          optionId: "hidden",
        });
        expect(actionFor(room, choice.player as "P1" | "P2", at)).toEqual(move);
        expect(JSON.stringify(stepsFor(room, other, at))).not.toContain(
          `"optionId":"${move.optionId}"`,
        );
        found = true;
      }
    }
    expect(found).toBe(true);
  });

  it("the claim time is in each message (the browser counts it down), 5 minutes unless set shorter", () => {
    const room = newRoom();
    expect(seatMessage(room, "P1", 0).claimAfterMs).toBe(CLAIM_AFTER_MS);
    const short = createRoom({
      gameId: GAME_ID,
      seed: 1,
      mode: "casual",
      creator: alice,
      now: 0,
      claimAfterMs: 4000,
    });
    joinRoom(short, bob, () => "P1");
    setConnected(short, "P1", true, 0);
    pickFirst(short, "P1", 0);
    setConnected(short, "P2", false, 0);
    expect(seatMessage(short, "P1", 0).claimAfterMs).toBe(4000);
    expect(claimWin(short, "P1", 3999).ok).toBe(false);
    expect(claimWin(short, "P1", 4000).ok).toBe(true);
  });

  it("M9c: a picker gone 5 minutes lets the other player make the First / Second pick (6.3.1.4)", () => {
    const room = newRoom("casual", "P2");
    setConnected(room, "P2", false, 1000);
    expect(seatMessage(room, "P1", 1000).canPick).toBe(false);
    expect(pickFirst(room, "P1", 0, 1000 + CLAIM_AFTER_MS - 1)).toEqual({
      ok: false,
      error: "not-your-pick",
    });
    expect(seatMessage(room, "P1", 1000 + CLAIM_AFTER_MS).canPick).toBe(true);
    expect(pickFirst(room, "P1", 1, 1000 + CLAIM_AFTER_MS)).toEqual({
      ok: true,
    });
    expect(room.data.record?.firstPick).toEqual({ player: "P1", card: 1 });
    expect(phaseOf(room)).toBe("playing");
  });

  it("M9c: only the creator can cancel, and only before anyone joins", () => {
    const room = createRoom({
      gameId: GAME_ID,
      seed: 1,
      mode: "casual",
      creator: alice,
      now: 0,
    });
    expect(canCancel(room, "P1")).toBe(true);
    expect(canCancel(room, "P2")).toBe(false);
    joinRoom(room, bob, () => "P1");
    expect(canCancel(room, "P1")).toBe(false);
  });

  it("M9d: the lobby lists listed games waiting for a second player, newest first, never your own", () => {
    const make = (
      gameId: string,
      now: number,
      listed: boolean,
      creator = alice,
    ) => {
      const room = createRoom({
        gameId,
        seed: 1,
        mode: "casual",
        creator,
        now,
        listed,
      });
      setConnected(room, "P1", true, now);
      return room;
    };
    const a = make("a0000000-0000-4000-8000-000000000000", 10, true);
    const b = make("b0000000-0000-4000-8000-000000000000", 20, true, {
      ...alice,
      playerId: "carol",
      name: "Carol",
    });
    const unlisted = make("c0000000-0000-4000-8000-000000000000", 30, false);
    const full = make("d0000000-0000-4000-8000-000000000000", 40, true);
    joinRoom(full, bob, () => "P1");
    const hostGone = make("e0000000-0000-4000-8000-000000000000", 50, true);
    setConnected(hostGone, "P1", false, 60);
    const rooms = [a, b, unlisted, full, hostGone];
    expect(openGames(rooms, "bob").map((g) => [g.host, g.createdAt])).toEqual([
      ["Carol", 20],
      ["Alice", 10],
    ]);
    // Alice's own game isn't offered to her; the decks never are.
    expect(openGames(rooms, "alice").map((g) => g.host)).toEqual(["Carol"]);
    expect(JSON.stringify(openGames(rooms, "bob"))).not.toContain(
      "monsterDeck",
    );
  });
});

describe("#251: a rematch at game over", () => {
  const finished = () => {
    const room = newRoom();
    pickFirst(room, room.data.picker ?? "P1", 0);
    concede(room, "P1", 5);
    return room;
  };
  const other = {
    ...bob,
    deckName: "Bob's other deck",
    deck: starter("ESD01"),
  };

  it("only once the game is over: either player offers with a deck, the other accepts with theirs", () => {
    const playing = newRoom();
    pickFirst(playing, playing.data.picker ?? "P1", 0);
    expect(offerRematch(playing, "P1", alice).ok).toBe(false);
    const room = finished();
    expect(seatMessage(room, "P2", 6).rematch).toMatchObject({
      by: null,
      canOffer: true,
    });
    expect(offerRematch(room, "P1", alice).ok).toBe(true);
    // Offered once: not again, and nothing starts until the other says yes.
    expect(offerRematch(room, "P1", alice).ok).toBe(false);
    expect(rematchPlayers(room)).toBeNull();
    expect(seatMessage(room, "P2", 6).rematch).toMatchObject({
      by: "P1",
      youReady: false,
      canOffer: true,
    });
    // Bob accepts with another deck: the new game's seats, same seats, Bob's new deck.
    expect(offerRematch(room, "P2", other).ok).toBe(true);
    expect(rematchPlayers(room)).toEqual({ P1: alice, P2: other });
  });

  it("a decline clears the offer; either may offer again", () => {
    const room = finished();
    expect(declineRematch(room, "P2").ok).toBe(false);
    offerRematch(room, "P1", alice);
    // The offerer can't decline their own offer.
    expect(declineRematch(room, "P1").ok).toBe(false);
    expect(declineRematch(room, "P2").ok).toBe(true);
    expect(seatMessage(room, "P1", 6).rematch).toMatchObject({
      by: "P1",
      declined: "P2",
      youReady: false,
      canOffer: true,
    });
    expect(rematchPlayers(room)).toBeNull();
    // Bob offers after all; Alice accepts.
    expect(offerRematch(room, "P2", bob).ok).toBe(true);
    expect(offerRematch(room, "P1", alice).ok).toBe(true);
    expect(rematchPlayers(room)).toEqual({ P1: alice, P2: bob });
  });
});

describe("#478 phase 4 (Paul, Nov 18): the Advisor in a casual game against a person", () => {
  const room = (allow: boolean, agree: boolean) => {
    const r = createRoom({
      gameId: GAME_ID,
      seed: 42,
      mode: "casual",
      creator: alice,
      now: 0,
      advisor: allow,
    });
    joinRoom(r, bob, () => "P2", agree);
    return r;
  };

  it("never in a Tournament game: asking for it there is refused", () => {
    expect(advisorAllowed("tournament", true)).toEqual({
      ok: false,
      error: "advisor-not-casual",
    });
    expect(advisorAllowed("casual", true).ok).toBe(true);
    expect(advisorAllowed("tournament", undefined).ok).toBe(true);
  });

  it("both agree per game: allowed by the creator and agreed by the joiner, else off for both", () => {
    expect(advisorOn(room(true, true))).toBe(true);
    expect(advisorOn(room(true, false))).toBe(false);
    expect(advisorOn(room(false, true))).toBe(false);
    const declined = room(true, false);
    expect(setAdvisor(declined, "P1", true)).toEqual({
      ok: false,
      error: "advisor-off",
    });
    // A game that never allowed it says nothing about the Advisor.
    expect(seatMessage(room(false, true), "P1", 0).advisor).toBeUndefined();
  });

  it("each player turns their own on; the other player sees it", () => {
    const r = room(true, true);
    expect(seatMessage(r, "P2", 0).advisor).toEqual({
      allowed: true,
      you: false,
      opponent: false,
    });
    expect(setAdvisor(r, "P1", true).ok).toBe(true);
    expect(seatMessage(r, "P1", 0).advisor).toMatchObject({
      you: true,
      opponent: false,
    });
    expect(seatMessage(r, "P2", 0).advisor).toMatchObject({
      you: false,
      opponent: true,
    });
    setAdvisor(r, "P1", false);
    expect(seatMessage(r, "P2", 0).advisor?.opponent).toBe(false);
  });

  it("before the joiner answers, it's waiting (allowed: null)", () => {
    const r = createRoom({
      gameId: GAME_ID,
      seed: 42,
      mode: "casual",
      creator: alice,
      now: 0,
      advisor: true,
    });
    expect(seatMessage(r, "P1", 0).advisor?.allowed).toBeNull();
    // Saved and loaded again (a restart), the agreement stays.
    joinRoom(r, bob, () => "P2", true);
    expect(advisorOn(roomFromData(r.data, 0))).toBe(true);
  });
});

describe("#478 phase 4 (Paul, Dec 13): Advisor answers and statistics in a game against a person", () => {
  const playing = (agree: boolean) => {
    const r = createRoom({
      gameId: GAME_ID,
      seed: 42,
      mode: "casual",
      creator: alice,
      now: 0,
      advisor: true,
    });
    joinRoom(r, bob, () => "P2", agree);
    setConnected(r, "P1", true, 0);
    setConnected(r, "P2", true, 0);
    pickFirst(r, "P2", 0, 0);
    return r;
  };
  const answer = (extra = {}) => ({
    actionIndex: 0,
    turn: 1,
    pick: { type: "pass", player: "P1" },
    pickLabel: "You: Pass",
    alternatives: [{ label: "Pass", visits: 9, winRate: 0.5 }],
    rules: [{ id: "play rule 1", effect: "favored", text: "x" }],
    answer: "disagree",
    reason: "wrongCard",
    note: "play the larva",
    community: "anonymous",
    ...extra,
  });

  it("the record of a game both agreed to says so and is left out of achievements", () => {
    expect(playing(true).data.record).toMatchObject({
      advisor: true,
      excludedFromAchievements: true,
    });
    expect(playing(false).data.record?.advisor).toBeUndefined();
  });

  it("an answer is saved to the record like a Kaiju Classroom one; a second at the same decision replaces it", () => {
    const r = playing(true);
    setAdvisor(r, "P1", true);
    const saved = answerAdvice(r, "P1", answer());
    expect(saved.ok).toBe(true);
    expect(r.data.record?.classroomAdvice).toEqual([
      expect.objectContaining({
        player: "P1",
        answer: "disagree",
        reason: "wrongCard",
        note: "play the larva",
        community: "anonymous",
      }),
    ]);
    answerAdvice(r, "P1", answer({ answer: "agree", community: "named" }));
    const list = r.data.record?.classroomAdvice ?? [];
    expect(list).toHaveLength(1);
    // Consent is a Disagree's only.
    expect(list[0]).toMatchObject({ answer: "agree" });
    expect(list[0]?.community).toBeUndefined();
  });

  it("refused with the player's Advisor off, from a game not agreed, or for a bad answer; a long note is cut", () => {
    const r = playing(true);
    expect(answerAdvice(r, "P1", answer()).ok).toBe(false);
    setAdvisor(r, "P1", true);
    expect(answerAdvice(r, "P1", answer({ answer: "maybe" }))).toEqual({
      ok: false,
      error: "bad-answer",
    });
    expect(answerAdvice(r, "P1", answer({ actionIndex: 999 })).ok).toBe(false);
    answerAdvice(r, "P1", answer({ note: "x".repeat(5000) }));
    expect(r.data.record?.classroomAdvice?.[0]?.note).toHaveLength(1000);
    expect(answerAdvice(playing(false), "P1", answer()).ok).toBe(false);
  });
});
