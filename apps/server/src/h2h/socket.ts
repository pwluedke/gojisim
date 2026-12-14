import { randomInt, randomUUID } from "node:crypto";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import type { ClassroomAdvice, SeatId } from "@gojisim/engine";
import { Server, type Socket } from "socket.io";
import type { Player } from "../players.js";
import { resolveDeck } from "./decks.js";
import {
  abandon,
  act,
  actionsFor,
  answerUndo,
  askUndo,
  canCancel,
  claimWin,
  concede,
  ABANDON_AFTER_MS,
  createRoom,
  declineRematch,
  historyBoard,
  joinRoom,
  advisorAllowed,
  answerAdvice,
  setAdvisor,
  openGames,
  phaseOf,
  pickCards,
  pickFirst,
  offerRematch,
  type Rematch,
  rematchPlayers,
  type SeatPlayer,
  type Result,
  type Room,
  SEATS,
  seatMessage,
  seatOf,
  setConnected,
  stepsFor,
  sweepVerdict,
} from "./room.js";
import { loadRooms, removeRoom, saveRoom, storeRecord } from "./store.js";

/*
 * Head to head over Socket.io (M9a), on the app server's own port, path `/socket.io`. A socket
 * is a signed-in player (the session cookie, checked at the handshake) and joins one game at a
 * time. Every event is answered through its acknowledgement (`{ ok, ... }` or `{ ok: false,
 * error }`); after any change each seat's sockets get a `state` event with that seat's
 * `seatMessage` only.
 */

const MINUTE = 60_000;
/** Per account per minute, like the upload routes' limit (moves allow a fast game). */
export const LIMITS = {
  create: 10,
  join: 30,
  move: 300,
  history: 300,
  lobby: 120,
} as const;
/** How often rooms are checked for abandoned and finished games. */
export const SWEEP_MS = 30_000;

export interface H2hOptions {
  db: DatabaseSync;
  /** The signed-in player of a handshake request (the session cookie), or `null`. */
  playerOf: (req: IncomingMessage) => Player | null;
  /** #601: the player of an Activity token (the handshake's `auth.token`), or `null`. */
  tokenPlayerOf?: (token: string) => Player | null;
  /** #601: another site whose pages may open the socket (the Activity's discordsays.com). */
  allowOrigin?: (req: IncomingMessage) => boolean;
  /** Saved rooms (`/data/h2h-rooms` on Railway). */
  roomsDir: string;
  /** Finished games' records go with the uploads. */
  recordsDir: string;
  now?: () => number;
  log?: (line: string) => void;
  /** Tests run the sweep by hand. */
  sweepEveryMs?: number | null;
  /** The dev server's e2e tests shorten the claim time (`H2H_CLAIM_MS`); default 5 minutes. */
  claimAfterMs?: number;
  /** #605: a game ended (the Discord challenge thread posts the result). */
  onGameEnded?: (gameId: string, result: GameSummary) => void;
  /** #605: a reserved or waiting game was dropped unstarted (its thread is closed). */
  onGameDropped?: (gameId: string) => void;
  /**
   * #478 phase 4: a player answered their Advisor; the server posts it like a Kaiju Classroom
   * answer (staff channels, and a Disagree to its deck's Discord channel if allowed).
   */
  onAdvice?: (advice: {
    gameId: string;
    playerId: string;
    playerName: string;
    deckNames: Record<SeatId, string>;
    /** Both decks, only to tell a game with a private-set card (never posted). */
    decks: unknown[];
    entry: ClassroomAdvice;
  }) => void;
}

/** #605: how a game ended, for its Discord thread. */
export interface GameSummary {
  /** The winner's name, or `null` (a draw or an abandoned game). */
  winner: string | null;
  /** `"concession"`, `"claim"`, `"abandoned"` or the rules' own reason. */
  reason: string;
  turns: number;
}

export interface H2h {
  io: Server;
  /** Whether `gameId` is a head to head game (uploads can't use its id). */
  isGame: (gameId: string) => boolean;
  sweep: () => Promise<void>;
  /** Rooms in memory (tests). */
  rooms: Map<string, Room>;
  /**
   * #600: a Discord challenge's game, reserved for two Discord accounts: link-only, no room yet.
   * The first of them to pick a deck on `/online/<id>` makes it (P1), the other joins; nobody
   * else can. Dropped after `ABANDON_AFTER_MS` if neither came. Answers the game id.
   */
  reserve: (r: {
    mode: "casual" | "tournament";
    invited: { discordId: string; name: string }[];
  }) => string;
  /**
   * #601 PR 3: the challenge game a Discord account is invited to, for the Activity to open:
   * the newest reservation inviting them, else the newest unfinished game they're invited to.
   */
  gameFor: (discordId: string) => string | null;
  /** Resolves once the saved rooms are loaded. */
  ready: Promise<void>;
  close: () => Promise<void>;
}

/** A browser's handshake from another site is refused (the cookie alone isn't enough). */
export function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

type Ack = (answer: object) => void;
const GAME_ID = /^[0-9a-f-]{36}$/;

export function attachH2h(
  server: HttpServer,
  {
    db,
    playerOf,
    tokenPlayerOf,
    allowOrigin,
    roomsDir,
    recordsDir,
    now = Date.now,
    log = (line) => console.error(line),
    sweepEveryMs = SWEEP_MS,
    claimAfterMs,
    onGameEnded,
    onGameDropped,
    onAdvice,
  }: H2hOptions,
): H2h {
  const rooms = new Map<string, Room>();
  /** #600: reserved challenge games not made yet (in memory: a restart drops them). */
  const reserved = new Map<
    string,
    {
      mode: "casual" | "tournament";
      invited: { discordId: string; name: string }[];
      at: number;
    }
  >();
  const invitedHere = (ids: readonly string[] | undefined, p: Player) =>
    !ids || (p.discordId !== null && ids.includes(p.discordId));
  // Saved rooms come back after a restart; every event waits for them.
  const ready = loadRooms(roomsDir, now(), log).then((saved) => {
    for (const room of saved) rooms.set(room.data.gameId, room);
  });
  const io = new Server(server, {
    path: "/socket.io",
    serveClient: false,
    // Other WebSocket upgrades on the same server are left alone (the Vite dev server's own).
    destroyUpgrade: false,
    allowRequest: (req, callback) =>
      callback(null, sameOrigin(req) || (allowOrigin?.(req) ?? false)),
  });
  const hits = new Map<string, number[]>();
  const allowed = (playerId: string, kind: keyof typeof LIMITS) => {
    const key = `${kind}:${playerId}`;
    const t = now();
    const recent = (hits.get(key) ?? []).filter((at) => t - at < MINUTE);
    if (recent.length >= LIMITS[kind]) return false;
    recent.push(t);
    hits.set(key, recent);
    return true;
  };

  const channel = (gameId: string, seat: SeatId) => `${gameId}:${seat}`;
  /**
   * Sends each seat its own state, with the steps after the first `from` actions (the count
   * before the change; none by default), and saves the room.
   */
  /**
   * M9d: sockets watching the lobby hear that the open games changed, and each asks for its own
   * list (without its player's own games).
   */
  const lobbyChanged = (room: Room) => {
    if (room.data.listed) io.to("lobby").emit("lobby-changed");
  };
  const changed = async (room: Room, from?: number) => {
    lobbyChanged(room);
    for (const seat of SEATS)
      if (room.data.seats[seat])
        io.to(channel(room.data.gameId, seat)).emit(
          "state",
          seatMessage(
            room,
            seat,
            now(),
            from === undefined ? [] : stepsFor(room, seat, from),
          ),
        );
    if (phaseOf(room) === "over") return;
    await saveRoom(roomsDir, room);
  };
  /** A game that just ended: its record goes with the uploads, then the room file goes. */
  const ended = async (room: Room) => {
    await storeRecord(recordsDir, db, room, now());
    await removeRoom(roomsDir, room.data.gameId);
    if (onGameEnded) {
      const record = room.data.record;
      const outcome = record?.outcome;
      const seat = outcome?.winner as SeatId | null | undefined;
      onGameEnded(room.data.gameId, {
        winner: seat ? (room.data.seats[seat]?.name ?? null) : null,
        reason:
          record?.h2hEnd === "claimed" ? "claim" : (outcome?.reason ?? "ended"),
        turns: room.states.at(-1)?.turn ?? 0,
      });
    }
  };

  const sweep = async () => {
    await ready;
    for (const [id, r] of reserved)
      if (now() - r.at >= ABANDON_AFTER_MS) {
        reserved.delete(id);
        onGameDropped?.(id);
      }
    for (const room of [...rooms.values()]) {
      const verdict = sweepVerdict(room, now());
      if (verdict === "abandon") {
        abandon(room, now());
        await ended(room);
        await changed(room);
      } else if (verdict === "drop") {
        if (!room.data.record) onGameDropped?.(room.data.gameId);
        rooms.delete(room.data.gameId);
        lobbyChanged(room);
        await removeRoom(roomsDir, room.data.gameId);
      }
    }
  };
  const timer =
    sweepEveryMs === null
      ? null
      : setInterval(() => {
          sweep().catch((error: unknown) =>
            log(`GojiSim: head to head sweep failed: ${String(error)}`),
          );
        }, sweepEveryMs);
  timer?.unref();

  io.use((socket, next) => {
    const token = (socket.handshake.auth as { token?: unknown } | undefined)
      ?.token;
    const player =
      playerOf(socket.request) ??
      (typeof token === "string" && tokenPlayerOf
        ? tokenPlayerOf(token)
        : null);
    if (!player) {
      next(new Error("not-signed-in"));
      return;
    }
    socket.data.player = player;
    next();
  });

  io.on("connection", (socket: Socket) => {
    const player = socket.data.player as Player;
    /** The game this socket is in, and its seat. */
    let joined: { room: Room; seat: SeatId } | null = null;

    const enter = async (room: Room, seat: SeatId) => {
      if (joined) await leave();
      joined = { room, seat };
      await socket.join(channel(room.data.gameId, seat));
      setConnected(room, seat, true, now());
      await changed(room);
    };
    const leave = async () => {
      if (!joined) return;
      const { room, seat } = joined;
      joined = null;
      await socket.leave(channel(room.data.gameId, seat));
      const others = await io
        .in(channel(room.data.gameId, seat))
        .fetchSockets();
      if (others.length === 0) {
        setConnected(room, seat, false, now());
        if (rooms.has(room.data.gameId)) await changed(room);
      }
    };

    /** Runs a handler with its errors answered, never thrown (a socket error must not stop the server). */
    const on = (
      event: string,
      handler: (payload: Record<string, unknown>) => Promise<object>,
    ) => {
      socket.on(event, (payload: unknown, ack?: unknown) => {
        const reply: Ack = typeof ack === "function" ? (ack as Ack) : () => {};
        const body =
          typeof payload === "object" && payload !== null
            ? (payload as Record<string, unknown>)
            : {};
        ready
          .then(() => handler(body))
          .then(reply)
          .catch((error: unknown) => {
            log(`GojiSim: head to head ${event} failed: ${String(error)}`);
            reply({ ok: false, error: "server-error" });
          });
      });
    };
    const reservedOf = (body: Record<string, unknown>) => {
      const id = body["gameId"];
      return typeof id === "string" && GAME_ID.test(id)
        ? reserved.get(id)
        : undefined;
    };
    const roomOf = (body: Record<string, unknown>) => {
      const id = body["gameId"];
      return typeof id === "string" && GAME_ID.test(id)
        ? rooms.get(id)
        : undefined;
    };
    /** The socket's own game and seat, for the in-game events. */
    const mine = (body: Record<string, unknown>) => {
      const room = roomOf(body);
      return room && joined?.room === room ? joined : null;
    };
    /** Runs a room change; a game it ends is stored once, then every seat hears of it. */
    const answer = async (room: Room, change: () => Result) => {
      const wasOver = phaseOf(room) === "over";
      const from = room.data.record?.actions.length ?? 0;
      const result = change();
      if (!result.ok) return result;
      if (!wasOver && phaseOf(room) === "over") await ended(room);
      await changed(room, from);
      return { ok: true };
    };

    on("create", async (body) => {
      if (!allowed(player.id, "create"))
        return { ok: false, error: "rate-limited" };
      const mode = body["mode"] === "tournament" ? "tournament" : "casual";
      // #478 phase 4: the Advisor may be allowed in a casual game only.
      const advisor = advisorAllowed(mode, body["advisor"]);
      if (!advisor.ok) return advisor;
      const deck = resolveDeck(
        db,
        player.id,
        body["deck"],
        mode,
        new Date(now()),
      );
      if (!deck.ok) return deck;
      const gameId = randomUUID();
      const room = createRoom({
        gameId,
        seed: randomInt(2 ** 31),
        mode,
        creator: {
          playerId: player.id,
          name: player.displayName,
          deckName: deck.deckName,
          deck: deck.deck,
        },
        now: now(),
        ...(claimAfterMs === undefined ? {} : { claimAfterMs }),
        listed: body["listed"] === true,
        advisor: body["advisor"] === true,
      });
      rooms.set(gameId, room);
      await enter(room, "P1");
      return { ok: true, gameId };
    });

    /** Before joining: who invited you, and whether the game is still open. */
    on("peek", async (body) => {
      const room = roomOf(body);
      if (!room) {
        // #600: a challenge's game nobody has opened yet: the other player is the host.
        const r = reservedOf(body);
        if (!r) return { ok: false, error: "no-such-game" };
        if (
          !invitedHere(
            r.invited.map((i) => i.discordId),
            player,
          )
        )
          return { ok: false, error: "not-invited" };
        const other = r.invited.find((i) => i.discordId !== player.discordId);
        return {
          ok: true,
          host: other?.name ?? null,
          mode: r.mode,
          phase: "waiting",
          seat: null,
        };
      }
      if (
        !invitedHere(room.data.invited, player) &&
        seatOf(room, player.id) === null
      )
        return { ok: false, error: "not-invited" };
      const seat = seatOf(room, player.id);
      return {
        ok: true,
        host: room.data.seats.P1?.name ?? null,
        mode: room.data.mode,
        phase: phaseOf(room),
        seat,
        // #478 phase 4: the joiner is asked to agree to the Advisor.
        advisor: !!room.data.advisor,
      };
    });

    on("join", async (body) => {
      if (!allowed(player.id, "join"))
        return { ok: false, error: "rate-limited" };
      const id = body["gameId"];
      const r = reservedOf(body);
      if (!roomOf(body) && r && typeof id === "string") {
        // #600: the first invited player to pick a deck makes the challenge's game (P1).
        if (
          !invitedHere(
            r.invited.map((i) => i.discordId),
            player,
          )
        )
          return { ok: false, error: "not-invited" };
        const deck = resolveDeck(
          db,
          player.id,
          body["deck"],
          r.mode,
          new Date(now()),
        );
        if (!deck.ok) return deck;
        const made = createRoom({
          gameId: id,
          seed: randomInt(2 ** 31),
          mode: r.mode,
          creator: {
            playerId: player.id,
            name: player.displayName,
            deckName: deck.deckName,
            deck: deck.deck,
          },
          now: now(),
          ...(claimAfterMs === undefined ? {} : { claimAfterMs }),
        });
        made.data.invited = r.invited.map((i) => i.discordId);
        reserved.delete(id);
        rooms.set(id, made);
        await enter(made, "P1");
        return { ok: true, seat: "P1", actions: actionsFor(made, "P1") };
      }
      const room = roomOf(body);
      if (!room) return { ok: false, error: "no-such-game" };
      if (
        seatOf(room, player.id) === null &&
        !invitedHere(room.data.invited, player)
      )
        return { ok: false, error: "not-invited" };
      if (seatOf(room, player.id) === null) {
        const deck = resolveDeck(
          db,
          player.id,
          body["deck"],
          room.data.mode,
          new Date(now()),
        );
        if (!deck.ok) return deck;
        const result = joinRoom(
          room,
          {
            playerId: player.id,
            name: player.displayName,
            deckName: deck.deckName,
            deck: deck.deck,
          },
          undefined,
          body["advisor"] === true,
        );
        if (!result.ok) return result;
      }
      const seat = seatOf(room, player.id) as SeatId;
      await enter(room, seat);
      return { ok: true, seat, actions: actionsFor(room, seat) };
    });

    /** A refresh or a dropped connection: back into the player's own seat. */
    on("rejoin", async (body) => {
      if (!allowed(player.id, "join"))
        return { ok: false, error: "rate-limited" };
      const room = roomOf(body);
      const seat = room ? seatOf(room, player.id) : null;
      if (!room || !seat) return { ok: false, error: "no-such-game" };
      await enter(room, seat);
      return { ok: true, seat, actions: actionsFor(room, seat) };
    });

    on("leave", async () => {
      await leave();
      return { ok: true };
    });

    /**
     * #478 phase 4: turns the player's own Advisor on or off in a game where both agreed; the
     * other player sees it. Turned on, the answer carries the player's own deck (never the
     * other's) for the Advisor in their browser.
     */
    on("advisor", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      const turnOn = body["on"] === true;
      const result = await answer(at.room, () =>
        setAdvisor(at.room, at.seat, turnOn),
      );
      if (!result.ok || !turnOn) return result;
      const own = at.room.data.seats[at.seat]?.deck;
      return { ok: true, deck: own ?? null };
    });

    /** #478 phase 4 (Paul, Dec 13): the player's answer to their Advisor, saved and posted. */
    on("advisor-answer", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      if (!allowed(player.id, "move"))
        return { ok: false, error: "rate-limited" };
      const result = answerAdvice(at.room, at.seat, body["entry"]);
      if (!result.ok) return result;
      await changed(at.room);
      const seats = at.room.data.seats;
      const me = seats[at.seat];
      if (me && seats.P1 && seats.P2)
        onAdvice?.({
          gameId: at.room.data.gameId,
          playerId: me.playerId,
          playerName: me.name,
          deckNames: { P1: seats.P1.deckName, P2: seats.P2.deckName },
          decks: at.room.data.record?.decks ?? [],
          entry: result.entry,
        });
      return { ok: true };
    });

    on("pick", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      const card = body["card"];
      if (card !== 0 && card !== 1) return { ok: false, error: "bad-card" };
      return answer(at.room, () => pickFirst(at.room, at.seat, card, now()));
    });

    on("act", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      if (!allowed(player.id, "move"))
        return { ok: false, error: "rate-limited" };
      const seq = body["seq"];
      if (typeof seq !== "number") return { ok: false, error: "bad-action" };
      return answer(at.room, () =>
        act(at.room, at.seat, seq, body["action"], now()),
      );
    });

    /** A confirmed multi-card pick: the option ids in pick order, then Done if `done`. */
    on("pick-cards", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      if (!allowed(player.id, "move"))
        return { ok: false, error: "rate-limited" };
      const seq = body["seq"];
      if (typeof seq !== "number") return { ok: false, error: "bad-pick" };
      return answer(at.room, () =>
        pickCards(
          at.room,
          at.seat,
          seq,
          body["optionIds"],
          body["done"] === true,
          now(),
        ),
      );
    });

    /** M9c: the creator cancels a game nobody has joined: the room and its link are gone. */
    on("cancel", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      if (!canCancel(at.room, at.seat))
        return { ok: false, error: "no-cancel" };
      rooms.delete(at.room.data.gameId);
      lobbyChanged(at.room);
      await removeRoom(roomsDir, at.room.data.gameId);
      joined = null;
      return { ok: true };
    });

    /**
     * M9d: the lobby's open games for this player; the socket then hears `lobby-changed` when
     * they change.
     */
    on("lobby", async () => {
      if (!allowed(player.id, "lobby"))
        return { ok: false, error: "rate-limited" };
      await socket.join("lobby");
      return { ok: true, games: openGames(rooms.values(), player.id) };
    });

    on("concede", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      return answer(at.room, () => concede(at.room, at.seat, now()));
    });

    on("undo-ask", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      return answer(at.room, () => askUndo(at.room, at.seat));
    });

    on("undo-answer", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      return answer(at.room, () =>
        answerUndo(at.room, at.seat, body["accept"] === true, now()),
      );
    });

    /**
     * #251: a rematch at game over, offered or accepted with the deck this player brings:
     * `deck: "keep"` for the same one, or a deck choice as in `create`. Both yes: the new game
     * (the same seats, First / Second picked again), and both seats hear its id.
     */
    on("rematch", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      if (!allowed(player.id, "create"))
        return { ok: false, error: "rate-limited" };
      const { room, seat } = at;
      const kept = room.data.seats[seat];
      if (!kept) return { ok: false, error: "no-rematch" };
      let brings: SeatPlayer = { ...kept, name: player.displayName };
      if (body["deck"] !== "keep") {
        const deck = resolveDeck(
          db,
          player.id,
          body["deck"],
          room.data.mode,
          new Date(now()),
        );
        if (!deck.ok) return deck;
        brings = { ...brings, deckName: deck.deckName, deck: deck.deck };
      }
      const result = offerRematch(room, seat, brings);
      if (!result.ok) return result;
      const seats = rematchPlayers(room);
      if (seats) {
        const gameId = randomUUID();
        const next = createRoom({
          gameId,
          seed: randomInt(2 ** 31),
          mode: room.data.mode,
          creator: seats.P1,
          now: now(),
          ...(claimAfterMs === undefined ? {} : { claimAfterMs }),
        });
        joinRoom(next, seats.P2);
        rooms.set(gameId, next);
        await saveRoom(roomsDir, next);
        (room.data.rematch as Rematch).gameId = gameId;
      }
      await changed(room);
      return { ok: true };
    });

    on("rematch-decline", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      const result = declineRematch(at.room, at.seat);
      if (!result.ok) return result;
      await changed(at.room);
      return { ok: true };
    });

    on("claim", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      return answer(at.room, () => claimWin(at.room, at.seat, now()));
    });

    on("history", async (body) => {
      const at = mine(body);
      if (!at) return { ok: false, error: "not-in-game" };
      if (!allowed(player.id, "history"))
        return { ok: false, error: "rate-limited" };
      const model = historyBoard(at.room, at.seat, Number(body["index"]));
      return model ? { ok: true, model } : { ok: false, error: "bad-index" };
    });

    socket.on("disconnect", () => {
      leave().catch((error: unknown) =>
        log(`GojiSim: head to head leave failed: ${String(error)}`),
      );
    });
  });

  return {
    io,
    isGame: (gameId) =>
      rooms.has(gameId.toLowerCase()) || reserved.has(gameId.toLowerCase()),
    reserve: ({ mode, invited }) => {
      const gameId = randomUUID();
      reserved.set(gameId, { mode, invited, at: now() });
      return gameId;
    },
    gameFor: (discordId) => {
      let best: { id: string; at: number } | null = null;
      for (const [id, r] of reserved)
        if (
          r.invited.some((i) => i.discordId === discordId) &&
          (!best || r.at > best.at)
        )
          best = { id, at: r.at };
      if (best) return best.id;
      for (const room of rooms.values())
        if (
          room.data.invited?.includes(discordId) &&
          phaseOf(room) !== "over" &&
          (!best || room.data.createdAt > best.at)
        )
          best = { id: room.data.gameId, at: room.data.createdAt };
      return best?.id ?? null;
    },
    sweep,
    rooms,
    ready,
    close: async () => {
      if (timer) clearInterval(timer);
      await io.close();
    },
  };
}
