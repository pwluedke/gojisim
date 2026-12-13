import { describe, expect, it } from "vitest";
import { type Action, getLegalActions, type GameState } from "@gojisim/engine";
import {
  fetchConfig,
  latestBotMove,
  recentBotMoves,
  REPORT_MOVES_MAX,
  testSiteEnabled,
  uploadRecord,
  isSmokeCheck,
  SMOKE_CHECK_KEY,
  crashToReport,
  MAILBOX_NAME,
  withBugReport,
  withFeedback,
  withCrash,
  withIdea,
  withOpponentHandShown,
} from "./collection";
import { type DeckOption, deckOptions } from "./decks";
import {
  newSession,
  type Session,
  sessionFromRecord,
  undoSession,
  withAction,
} from "./session";

const decks = () => {
  const [a, b] = deckOptions([]);
  if (!a || !b) throw new Error("no decks");
  return [a, b] as [DeckOption, DeckOption];
};
const human = { kind: "human" } as const;
const bot = { kind: "bot", difficulty: 90 } as const;

/** Plays the first legal non-concede action for whoever decides, `n` times. */
function play(session: Session, n: number): Session {
  let current = session;
  for (let i = 0; i < n; i++) {
    const state = current.states[current.position] as GameState;
    const who = state.pendingChoice?.player ?? state.turnPlayer;
    const action = getLegalActions(state, who).find(
      (a) => a.type !== "concede",
    ) as Action;
    current = withAction(current, action);
  }
  return current;
}

describe("game collection in the browser (M13b)", () => {
  it('#330: the moves offered are every bot decision since the last report, newest first, choices on the human\'s turn marked "(on your turn)", at most 30', () => {
    // Seed 1: first-legal play gives the bot a choice on the human's turn by action 35.
    let session = newSession(1, decks(), { P1: human, P2: bot });
    // Play until the bot has made a choice during the human's own turn (a decision of P2's
    // while P1 is the turn player).
    const onHumanTurn = () =>
      session.record.actions.some(
        (a, i) =>
          a.player === "P2" &&
          (session.states[i] as GameState).turnPlayer === "P1",
      );
    for (let n = 0; n < 600 && !onHumanTurn(); n++) session = play(session, 1);
    expect(onHumanTurn()).toBe(true);
    const moves = recentBotMoves(session);
    const { actions } = session.record;
    const bots = actions
      .map((a, i) => i)
      .filter((i) => actions[i]?.player === "P2")
      .reverse()
      .slice(0, REPORT_MOVES_MAX);
    expect(moves.map((m) => m.actionIndex)).toEqual(bots);
    expect(moves[0]).toEqual(latestBotMove(session));
    for (const m of moves) {
      const yours =
        (session.states[m.actionIndex] as GameState).turnPlayer === "P1";
      expect(m.onYourTurn === true).toBe(yours);
      expect(m.when.endsWith("(on your turn)")).toBe(yours);
    }
    // The cap: never more than REPORT_MOVES_MAX.
    expect(moves.length).toBeLessThanOrEqual(REPORT_MOVES_MAX);
    // After a Bad Bot! report, the reported move and the bot's decisions after it (a second report
    // on the same move still works).
    const at = moves[0]!.actionIndex;
    const reported = withFeedback(session, {
      kind: "bad",
      actionIndex: at,
      label: moves[0]!.label,
      text: "x",
      reporter: "T",
      at: "2026-12-13T00:00:00Z",
    } as never);
    expect(recentBotMoves(reported).map((m) => m.actionIndex)).toEqual([at]);
  });

  it("Bad Bot! marks the bot's latest action, and nothing before the bot has acted", () => {
    const start = newSession(2, decks(), { P1: human, P2: bot });
    expect(latestBotMove(start)).toBeNull();
    // Play until the bot has acted, then a few more moves.
    let session = start;
    while (!session.record.actions.some((a) => a.player === "P2"))
      session = play(session, 1);
    session = play(session, 3);
    const move = latestBotMove(session);
    const index = session.record.actions.map((a) => a.player).lastIndexOf("P2");
    expect(move?.actionIndex).toBe(index);
    expect(move?.label).toMatch(/^Bot \(Hard\): /);
    // The popups show the move in announcement wording ("Bot (Hard): plays …").
    expect(move?.plain).toMatch(/^Bot \(Hard\): [a-z]/);
    expect(move?.when).toMatch(/^Turn \d+, (Start|Main|Counter|End) phase$/);
  });

  it("reports and bug notes are added to the record and kept through a reload", () => {
    const session = play(newSession(3, decks(), { P1: human, P2: bot }), 4);
    const feedback = {
      actionIndex: 1,
      label: "Bot (Hard): Pass (Turn 1, Main phase)",
      text: "passed with a play left",
      reporter: "Dr. Serizawa",
      at: "2026-10-28T12:00:00.000Z",
    };
    const bug = {
      actionIndex: 4,
      text: "a card vanished",
      reporter: "Dr. Serizawa",
      at: "2026-10-28T12:01:00.000Z",
    };
    const both = withBugReport(withFeedback(session, feedback), bug);
    expect(both.record.botFeedback).toEqual([feedback]);
    expect(both.record.bugReports).toEqual([bug]);
    // Information only: the game is the same, and a saved file brings them back.
    expect(both.states).toBe(session.states);
    const loaded = sessionFromRecord(JSON.stringify(both.record));
    expect(loaded.record.botFeedback).toEqual([feedback]);
    expect(loaded.record.bugReports).toEqual([bug]);
  });

  it('a Monster Island Mailbox suggestion (#107) is its own `kind: "idea"` entry, kept through a reload', () => {
    const session = play(newSession(3, decks(), { P1: human, P2: bot }), 2);
    const idea = {
      kind: "idea" as const,
      actionIndex: 2,
      text: "a deck builder",
      reporter: "Dr. Serizawa",
      at: "2026-10-29T12:00:00.000Z",
    };
    const next = withIdea(session, idea);
    expect(next.record.ideas).toEqual([idea]);
    expect(next.record.bugReports).toBeUndefined();
    expect(next.record.botFeedback).toBeUndefined();
    expect(next.states).toBe(session.states);
    expect(sessionFromRecord(JSON.stringify(next.record)).record.ideas).toEqual(
      [idea],
    );
    expect(MAILBOX_NAME).toBe("Monster Island Mailbox");
  });

  it("#95: a crash uploads only for the app's own code, with the Test Site and sharing on, once per game", () => {
    const session = play(newSession(5, decks(), { P1: human, P2: bot }), 2);
    const origin = "https://gojisim.example";
    const error = (stack: string | undefined) => ({
      message: "boom",
      source: "window" as const,
      at: "2026-10-30T22:00:00.000Z",
      ...(stack ? { stack } : {}),
    });
    const app = error(
      `Error: boom\n    at play (${origin}/assets/index-abc.js:1:2345)`,
    );
    const page = { testSite: true, shareGames: true, origin, lastAnswer: null };
    const crash = crashToReport(session, app, page);
    expect(crash).toEqual({
      message: "boom",
      stack: app.stack,
      source: "window",
      at: "2026-10-30T22:00:00.000Z",
      actionIndex: session.position,
      // #136: the turn and phase, for the staff channel's post.
      when: "Turn 1, Main phase",
    });
    // Firefox and Safari stacks have no message line: the first line can be the app's frame.
    expect(
      crashToReport(
        session,
        error(
          `play@${origin}/assets/index-abc.js:1:2345\n@${origin}/assets/index-abc.js:1:99`,
        ),
        page,
      ),
    ).not.toBeNull();
    // A message that quotes the site's URL isn't a frame.
    expect(
      crashToReport(
        session,
        error(
          `Error: fetch ${origin}/api/games failed\n    at x (chrome-extension://abc/content.js:1:1)`,
        ),
        page,
      ),
    ).toBeNull();
    // Not the app's: an extension's script, another site's, or no stack at all.
    for (const stack of [
      "Error: boom\n    at x (chrome-extension://abc/content.js:1:1)",
      "Error: boom\n    at x (https://cdn.example.com/lib.js:1:1)",
      undefined,
    ])
      expect(crashToReport(session, error(stack), page)).toBeNull();
    // Off with the Test Site or sharing off.
    expect(
      crashToReport(session, app, { ...page, testSite: false }),
    ).toBeNull();
    expect(
      crashToReport(session, app, { ...page, shareGames: false }),
    ).toBeNull();
    // Once per game: a record that has a crash (loaded or reloaded included) never sends another.
    const crashed = withCrash(session, crash as NonNullable<typeof crash>);
    expect(crashToReport(crashed, app, page)).toBeNull();
    expect(
      sessionFromRecord(JSON.stringify(crashed.record)).record.crash,
    ).toEqual(crash);
    // The last answer rides along.
    const answer = {
      action: { type: "pass", player: "P1" } as const,
      label: "Pass",
      at: "t",
    };
    expect(
      crashToReport(session, app, { ...page, lastAnswer: answer })?.lastAnswer,
    ).toEqual(answer);
  });

  it("Show opponent's hand flags the record once, at the index it was turned on; a game started with it is flagged at 0", () => {
    const session = play(newSession(4, decks(), { P1: human, P2: bot }), 3);
    const shown = withOpponentHandShown(session);
    expect(shown.record).toMatchObject({
      showOpponentHand: true,
      showOpponentHandAt: 3,
      excludedFromAchievements: true,
    });
    // Turning it on again later keeps the first index.
    expect(
      withOpponentHandShown(play(shown, 2)).record.showOpponentHandAt,
    ).toBe(3);
    const fromStart = newSession(
      4,
      decks(),
      { P1: human, P2: bot },
      {
        showOpponentHand: true,
      },
    );
    expect(fromStart.record).toMatchObject({
      showOpponentHand: true,
      showOpponentHandAt: 0,
      excludedFromAchievements: true,
    });
    const loaded = sessionFromRecord(JSON.stringify(shown.record));
    expect(loaded.record.showOpponentHandAt).toBe(3);
    expect(loaded.record.excludedFromAchievements).toBe(true);
  });

  it("every game gets a gameId (a UUID) that actions, undo and reloading keep; an older record gets one when loaded", () => {
    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const start = newSession(6, decks(), { P1: human, P2: bot });
    const id = start.record.gameId;
    expect(id).toMatch(uuid);
    // Another game, another id.
    expect(
      newSession(6, decks(), { P1: human, P2: bot }).record.gameId,
    ).not.toBe(id);
    const played = play(start, 4);
    expect(played.record.gameId).toBe(id);
    expect(undoSession(played).record.gameId).toBe(id);
    expect(sessionFromRecord(JSON.stringify(played.record)).record.gameId).toBe(
      id,
    );
    const { gameId: _gameId, ...older } = played.record;
    const loaded = sessionFromRecord(JSON.stringify(older)).record.gameId;
    expect(loaded).toMatch(uuid);
    expect(loaded).not.toBe(id);
  });

  it("the Test Site is on only when the server says so; an unreadable config leaves it off", async () => {
    expect(testSiteEnabled({ testSite: true })).toBe(true);
    expect(testSiteEnabled({ testSite: false })).toBe(false);
    expect(testSiteEnabled(null)).toBe(false);
    const answer = (body: unknown, ok = true) =>
      (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;
    expect(await fetchConfig(answer({ testSite: true }))).toEqual({
      testSite: true,
    });
    expect(await fetchConfig(answer({}, false))).toBeNull();
    const down = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await fetchConfig(down)).toBeNull();
  });

  it("an upload posts the record with its position, and reports whether the server stored it", async () => {
    const session = play(newSession(5, decks(), { P1: human, P2: bot }), 2);
    const sent: { url: string; body: string }[] = [];
    const server = (ok: boolean) =>
      (async (url: string, init: RequestInit) => {
        sent.push({ url, body: String(init.body) });
        return { ok };
      }) as unknown as typeof fetch;
    expect(await uploadRecord(session, server(true))).toBe(true);
    expect(sent[0]?.url).toBe("/api/games");
    expect(JSON.parse(sent[0]?.body ?? "{}")).toMatchObject({
      seed: 5,
      position: 2,
      actions: session.record.actions,
    });
    expect(await uploadRecord(session, server(false))).toBe(false);
    const down = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await uploadRecord(session, down)).toBe(false);
  });

  it("#151: a finished game's upload carries its outcome; the player is never sent", async () => {
    const session = play(newSession(5, decks(), { P1: human, P2: bot }), 2);
    const bodies: Record<string, unknown>[] = [];
    const server = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return { ok: true };
    }) as unknown as typeof fetch;
    await uploadRecord(session, server, false);
    expect("outcome" in (bodies[0] ?? {})).toBe(false);
    const last = session.states.at(-1) as GameState;
    const finished = {
      ...session,
      states: [
        ...session.states.slice(0, -1),
        {
          ...last,
          result: {
            winner: "P1" as const,
            reason: "concession" as const,
            rule: "1.2.3",
          },
        },
      ],
    };
    await uploadRecord(finished, server, false);
    expect(bodies[1]?.["outcome"]).toEqual({
      winner: "P1",
      reason: "concession",
    });
    for (const body of bodies) {
      expect("playerId" in body).toBe(false);
      expect("playerName" in body).toBe(false);
    }
  });

  it("#92: the smoke check's browser marks its uploads smokeCheck; others never carry it", async () => {
    const session = play(newSession(5, decks(), { P1: human, P2: bot }), 2);
    const bodies: Record<string, unknown>[] = [];
    const server = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return { ok: true };
    }) as unknown as typeof fetch;
    await uploadRecord(session, server, true);
    await uploadRecord(session, server, false);
    expect(bodies[0]?.["smokeCheck"]).toBe(true);
    expect("smokeCheck" in (bodies[1] ?? {})).toBe(false);
    const store = (value: string | null) => ({ getItem: () => value });
    expect(isSmokeCheck(store("1"))).toBe(true);
    expect(isSmokeCheck(store(null))).toBe(false);
    expect(isSmokeCheck(store("0"))).toBe(false);
    expect(
      isSmokeCheck({
        getItem: () => {
          throw new Error("SecurityError");
        },
      }),
    ).toBe(false);
    expect(SMOKE_CHECK_KEY).toBe("gojisim.smokeCheck");
  });
});
