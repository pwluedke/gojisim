import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adviceRecords, createAppServer } from "./index.js";
import {
  botLevels,
  communityMessage,
  deckLabel,
  disagreeChannel,
  disagreeChannelsFrom,
  firstAppFrame,
  gameContext,
  MESSAGE_MAX,
  newReports,
  POSTS_PER_UPLOAD,
  reportMessage,
  reportPoster,
  slackBody,
  slackText,
} from "./reports.js";

const GAME = "11111111-2222-4333-8444-555555555555";
const AT = (s: number) => `2026-10-30T21:00:${String(s).padStart(2, "0")}.000Z`;
const base = {
  version: 1,
  seed: 7,
  gameId: GAME,
  decks: [
    {
      id: "P1",
      monsterDeck: ["SECRET-MONSTER-1"],
      mainDeck: ["SECRET-CARD-1"],
    },
    {
      id: "P2",
      monsterDeck: ["SECRET-MONSTER-2"],
      mainDeck: ["SECRET-CARD-2"],
    },
  ],
  actions: [{ type: "pass", player: "P1" }],
  seats: {
    P1: { kind: "human" },
    P2: { kind: "bot", bot: "ismcts", settings: { difficulty: 20 } },
  },
  deckNames: { P1: "ESD01 official", P2: "Kaiju Rush" },
};
const bug = {
  actionIndex: 35,
  when: "Turn 6, Main phase",
  text: "Godzilla left zone 8 @everyone",
  reporter: "Tester",
  at: AT(1),
};
const bad = {
  kind: "bad",
  actionIndex: 34,
  label: "Bot (Easy): Move Godzilla (2023) to zone 2 (Turn 6, Main phase)",
  text: "big blunder",
  reporter: "Tester",
  at: AT(2),
};
const good = { ...bad, kind: "good", text: "nice", at: AT(3) };
const idea = {
  kind: "idea",
  actionIndex: 3,
  text: "Add a timer",
  reporter: "Tester",
  at: AT(4),
};
const crash = {
  message: "TypeError: x is undefined",
  stack:
    "TypeError: x is undefined\n    at applyAction (https://gojisim.somanygames.app/assets/index-abc.js:1:200)\n    at y (https://gojisim.somanygames.app/assets/index-abc.js:1:300)",
  source: "bot",
  at: AT(5),
  actionIndex: 40,
  when: "Turn 7, Battle phase",
};

describe("Discord staff reports (#136)", () => {
  it("finds each kind's new entries, and none that the game's earlier upload already had", () => {
    const record = {
      ...base,
      bugReports: [bug],
      botFeedback: [bad, good],
      ideas: [idea],
      crash,
    };
    expect(newReports(record, null).map((r) => r.kind)).toEqual([
      "Report bug",
      "Bad Bot!",
      "Good Bot!",
      "Mailbox",
      "Crash",
    ]);
    expect(newReports(record, record)).toEqual([]);
    const later = {
      ...record,
      bugReports: [bug, { ...bug, text: "second", at: AT(9) }],
    };
    expect(newReports(later, record).map((r) => r.text)).toEqual(["second"]);
    // An entry from before Good Bot! (no kind) is a Bad Bot!.
    const { kind: _k, ...old } = bad;
    expect(newReports({ ...base, botFeedback: [old] }, null)[0]?.kind).toBe(
      "Bad Bot!",
    );
    expect(newReports("junk", null)).toEqual([]);
    // #92: the post-deploy smoke check's game never posts.
    expect(newReports({ ...record, smokeCheck: true }, null)).toEqual([]);
  });

  it("a post names the kind, reporter, turn and phase, bots, decks, note and file, and never a decklist", () => {
    const record = { ...base, bugReports: [bug] };
    const [report] = newReports(record, null);
    const text = reportMessage(
      report!,
      gameContext(record),
      `2026-10-30/${GAME}.json`,
    );
    expect(text.split("\n")).toEqual([
      "**Report bug** · from Tester · Turn 6, Main phase",
      "human vs Easy · ESD01 official vs Kaiju Rush",
      "> Godzilla left zone 8 @everyone",
      `\`2026-10-30/${GAME}.json\` --at 35`,
    ]);
    expect(text).not.toContain("SECRET");
    const [b] = newReports({ ...base, botFeedback: [bad] }, null);
    expect(reportMessage(b!, gameContext(base), "f.json")).toContain(
      "**Bad Bot!** · from Tester · Turn 6, Main phase\nhuman vs Easy · ESD01 official vs Kaiju Rush\nMove: Bot (Easy): Move Godzilla (2023) to zone 2 (Turn 6, Main phase)",
    );
    const [m] = newReports({ ...base, ideas: [idea] }, null);
    const mail = reportMessage(m!, gameContext(base), "f.json");
    expect(mail.startsWith("**Mailbox** · from Tester\n")).toBe(true);
    expect(mail.endsWith("`f.json`")).toBe(true);
  });

  it('#624: a tutorial game\'s report says "[tutorial]" first, with its script and step, in staff and community posts', () => {
    const record = {
      ...base,
      tutorial: { script: "esd01", step: 12 },
      bugReports: [bug],
    };
    const [report] = newReports(record, null);
    expect(report?.tutorial).toBe("esd01, step 13");
    const text = reportMessage(report!, gameContext(record), "f.json");
    expect(text.split("\n")[0]).toBe(
      "[tutorial] **Report bug** · tutorial esd01, step 13 · from Tester · Turn 6, Main phase",
    );
    expect(
      communityMessage({ ...report!, community: "named" }, null).startsWith(
        "[tutorial] **Report bug** · from Tester",
      ),
    ).toBe(true);
    // Other games' posts are unchanged.
    const [plain] = newReports({ ...base, bugReports: [bug] }, null);
    expect(plain?.tutorial).toBeUndefined();
  });

  it("a crash post has the error and the first app frame; levels and Mystery Deck fill in", () => {
    const [c] = newReports({ ...base, crash }, null);
    const text = reportMessage(
      c!,
      gameContext({
        seats: {
          P1: { kind: "bot", settings: { difficulty: 90 } },
          P2: { kind: "bot", settings: { difficulty: 42 } },
        },
      }),
      "f.json",
    );
    expect(text).toContain(
      "**Crash** · Turn 7, Battle phase · source: bot\nHard vs Level 42 · Mystery Deck vs Mystery Deck",
    );
    expect(text).toContain("> TypeError: x is undefined");
    expect(text).toContain(
      "Frame: `at applyAction (https://gojisim.somanygames.app/assets/index-abc.js:1:200)`",
    );
    expect(text.endsWith("`f.json` --at 40")).toBe(true);
    expect(
      firstAppFrame(
        "Error\n@debugger eval code:1:1\nfn@https://a.app/x.js:1:2",
      ),
    ).toBe("fn@https://a.app/x.js:1:2");
  });

  it("a long note is cut so the post stays under Discord's limit, with the file last; multi-line notes stay quoted", () => {
    const [r] = newReports(
      {
        ...base,
        bugReports: [{ ...bug, text: `# heading\n${"x".repeat(5000)}` }],
      },
      null,
    );
    const text = reportMessage(r!, gameContext(base), "f.json");
    expect(text.length).toBeLessThanOrEqual(MESSAGE_MAX);
    expect(text).toContain("> # heading\n> xxx");
    expect(text).toContain("…");
    expect(text.endsWith("`f.json` --at 35")).toBe(true);
  });

  it("posts each new entry once with mentions off, caps a flood, and never throws", async () => {
    const bodies: unknown[] = [];
    const fake = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      },
    );
    const logs: string[] = [];
    const post = reportPoster({
      webhook: "https://discord.com/api/webhooks/1/secret",
      fetchImpl: fake as unknown as typeof fetch,
      log: (l) => logs.push(l),
    });
    expect(await post({ ...base, bugReports: [bug] }, null, "f.json")).toBe(1);
    expect(bodies[0]).toMatchObject({ allowed_mentions: { parse: [] } });
    const many = Array.from({ length: 12 }, (_, i) => ({
      ...bug,
      at: AT(10 + i),
    }));
    expect(await post({ ...base, bugReports: many }, null, "f.json")).toBe(
      POSTS_PER_UPLOAD + 1,
    );
    expect((bodies.at(-1) as { content: string }).content).toBe(
      "…and 7 more new entries in `f.json` (`pnpm feedback`).",
    );
    // This test is Discord's alone: Slack's webhook isn't set (its own test is below).
    const own = () => logs.filter((l) => !l.includes("SLACK_REPORTS_WEBHOOK"));
    expect(own()).toEqual([]);

    const down = reportPoster({
      webhook: "https://discord.com/api/webhooks/1/secret",
      fetchImpl: (async () => {
        throw new DOMException("timed out", "TimeoutError");
      }) as typeof fetch,
      log: (l) => logs.push(l),
    });
    expect(await down({ ...base, bugReports: [bug] }, null, "f.json")).toBe(0);
    const refused = reportPoster({
      webhook: "https://discord.com/api/webhooks/1/secret",
      fetchImpl: (async () =>
        new Response("", { status: 429 })) as typeof fetch,
      log: (l) => logs.push(l),
    });
    expect(await refused({ ...base, bugReports: [bug] }, null, "f.json")).toBe(
      0,
    );
    const missing = reportPoster({
      webhook: undefined,
      log: (l) => logs.push(l),
    });
    await missing({ ...base, bugReports: [bug] }, null, "f.json");
    await missing({ ...base, bugReports: [bug] }, null, "f.json");
    expect(own()).toEqual([
      "GojiSim: a Discord report post failed (TimeoutError).",
      "GojiSim: a Discord report post failed (HTTP 429).",
      "GojiSim: DISCORD_REPORTS_WEBHOOK isn't set; tester reports aren't posted to Discord.",
    ]);
    expect(logs.join("\n")).not.toContain("secret");
  });
});

describe("Slack #gojisim-reports (#146)", () => {
  const SLACK = "https://hooks.slack.com/services/T0/B0/slacksecret";
  const DISCORD = "https://discord.com/api/webhooks/1/discordsecret";

  it("the same message in Slack's format: &<> escaped so nothing mentions or links, bold as *bold*, the quote kept", () => {
    const note = {
      ...bug,
      text: "Godzilla left <!everyone> & <@U123> > zone 8\n> my quote",
    };
    const [r] = newReports({ ...base, bugReports: [note] }, null);
    const text = slackText(
      reportMessage(r!, gameContext(base), "2026-10-30/g.json"),
    );
    expect(text.split("\n")).toEqual([
      "*Report bug* · from Tester · Turn 6, Main phase",
      "human vs Easy · ESD01 official vs Kaiju Rush",
      "> Godzilla left &lt;!everyone&gt; &amp; &lt;@U123&gt; &gt; zone 8",
      "> &gt; my quote",
      "`2026-10-30/g.json` --at 35",
    ]);
    expect(slackBody("x")).toEqual({
      text: "x",
      unfurl_links: false,
      unfurl_media: false,
    });
  });

  it("each new entry goes to both webhooks, Slack's body to Slack; either works alone; missing ones warn once each, never with the address", async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(url),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response("ok");
    }) as typeof fetch;
    const logs: string[] = [];
    const both = reportPoster({
      webhook: DISCORD,
      slackWebhook: SLACK,
      fetchImpl: fake,
      log: (l) => logs.push(l),
    });
    expect(await both({ ...base, bugReports: [bug] }, null, "f.json")).toBe(2);
    expect(calls.map((c) => c.url)).toEqual([DISCORD, SLACK]);
    expect(calls[0]?.body).toMatchObject({ allowed_mentions: { parse: [] } });
    expect(calls[1]?.body["text"]).toContain("*Report bug*");
    expect("allowed_mentions" in (calls[1]?.body ?? {})).toBe(false);
    // Once per entry: the same upload again posts nothing.
    expect(
      await both(
        { ...base, bugReports: [bug] },
        { ...base, bugReports: [bug] },
        "f.json",
      ),
    ).toBe(0);
    // A flood: 5 and an "…and N more" line, on Slack too.
    calls.length = 0;
    const many = Array.from({ length: 8 }, (_, i) => ({
      ...bug,
      at: AT(30 + i),
    }));
    await both({ ...base, bugReports: many }, null, "f.json");
    expect(calls.filter((c) => c.url === SLACK)).toHaveLength(
      POSTS_PER_UPLOAD + 1,
    );
    // The smoke check's game posts nowhere.
    calls.length = 0;
    expect(
      await both(
        { ...base, smokeCheck: true, bugReports: [bug] },
        null,
        "f.json",
      ),
    ).toBe(0);
    expect(calls).toEqual([]);
    expect(logs).toEqual([]);

    const slackOnly = reportPoster({
      webhook: undefined,
      slackWebhook: SLACK,
      fetchImpl: fake,
      log: (l) => logs.push(l),
    });
    expect(
      await slackOnly({ ...base, bugReports: [bug] }, null, "f.json"),
    ).toBe(1);
    await slackOnly(
      { ...base, bugReports: [{ ...bug, at: AT(50) }] },
      null,
      "f.json",
    );
    const failing = reportPoster({
      webhook: undefined,
      slackWebhook: SLACK,
      fetchImpl: (async () =>
        new Response("no", { status: 403 })) as typeof fetch,
      log: (l) => logs.push(l),
    });
    expect(await failing({ ...base, bugReports: [bug] }, null, "f.json")).toBe(
      0,
    );
    expect(logs).toEqual([
      "GojiSim: DISCORD_REPORTS_WEBHOOK isn't set; tester reports aren't posted to Discord.",
      "GojiSim: DISCORD_REPORTS_WEBHOOK isn't set; tester reports aren't posted to Discord.",
      "GojiSim: a Slack report post failed (HTTP 403).",
    ]);
    expect(logs.join("\n")).not.toMatch(/secret/);
  });
});

describe("community posts: Report bug to #bugs, bot feedback to #bot-feedback (#214)", () => {
  const BUGS = "https://discord.example/api/webhooks/bugs";
  const BOTS = "https://discord.example/api/webhooks/bot-feedback";
  const record = {
    ...base,
    playerName: "Kong Fan",
    bugReports: [{ ...bug, community: "named" }],
    botFeedback: [
      { ...bad, community: "anonymous" },
      { ...good, community: "none" },
    ],
    ideas: [idea],
    crash,
  };
  const fakeFetch = () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(url),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response("ok");
    }) as typeof fetch;
    return { calls, fake };
  };

  it("a community post has the kind, the name unless posted without it, turn and phase, the bot level for bot feedback and the note", () => {
    const [b, bb] = newReports(record, null);
    expect(communityMessage(b!, botLevels(record))).toBe(
      "**Report bug** · from Kong Fan · Turn 6, Main phase\n> Godzilla left zone 8 @everyone",
    );
    expect(communityMessage(bb!, botLevels(record))).toBe(
      "**Bad Bot!** · Turn 6, Main phase · vs Easy bot\n> big blunder",
    );
  });

  it("nothing private reaches a community post: no file, deck lists, move label or ids (#430: the deck names do)", async () => {
    const { calls, fake } = fakeFetch();
    const post = reportPoster({
      webhook: undefined,
      bugsWebhook: BUGS,
      botFeedbackWebhook: BOTS,
      fetchImpl: fake,
      log: () => {},
    });
    await post(record, null, "2026-10-30/" + GAME + ".json");
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      const text = JSON.stringify(c.body);
      for (const secret of [
        GAME,
        ".json",
        "SECRET",
        "Monster deck (",
        "Main deck (",
        "Move Godzilla",
        "--at",
      ])
        expect(text, secret).not.toContain(secret);
      expect(c.body).toMatchObject({ allowed_mentions: { parse: [] } });
    }
  });

  it('#430 (Paul): the deck names read "mirror <name>" when both seats run the same deck, else "<name> vs <name>", in the staff and the community posts', () => {
    const mirror = {
      ...record,
      deckNames: { P1: "Wrangler (generic)", P2: "Wrangler (generic)" },
    };
    expect(deckLabel(mirror)).toBe("mirror Wrangler (generic)");
    expect(deckLabel(record)).toBe("ESD01 official vs Kaiju Rush");
    expect(deckLabel({ ...record, deckNames: {} })).toBe(
      "Mystery Deck vs Mystery Deck",
    );
    expect(gameContext(mirror).decks).toBe("mirror Wrangler (generic)");
    const [, bb] = newReports(mirror, null);
    expect(communityMessage(bb!, botLevels(mirror), deckLabel(mirror))).toBe(
      "**Bad Bot!** · Turn 6, Main phase · vs Easy bot · mirror Wrangler (generic)\n> big blunder",
    );
  });

  it("each kind goes to its channel; opted-out entries, the Mailbox and crashes stay off them", async () => {
    const { calls, fake } = fakeFetch();
    const post = reportPoster({
      webhook: undefined,
      bugsWebhook: BUGS,
      botFeedbackWebhook: BOTS,
      fetchImpl: fake,
      log: () => {},
    });
    expect(await post(record, null, "f.json")).toBe(2);
    expect(
      calls.map((c) => [c.url, String(c.body["content"]).split("\n")[0]]),
    ).toEqual([
      [
        BUGS,
        "**Report bug** · from Kong Fan · Turn 6, Main phase · ESD01 official vs Kaiju Rush",
      ],
      [
        BOTS,
        "**Bad Bot!** · Turn 6, Main phase · vs Easy bot · ESD01 official vs Kaiju Rush",
      ],
    ]);
    // An entry from an app before #214 (no `community`) was never offered: not posted.
    calls.length = 0;
    await post({ ...base, bugReports: [bug] }, null, "f.json");
    expect(calls).toEqual([]);
  });

  it("unset community webhooks post nothing and log once each, never with an address", async () => {
    const { calls, fake } = fakeFetch();
    const logs: string[] = [];
    const post = reportPoster({
      webhook: undefined,
      fetchImpl: fake,
      log: (l) => logs.push(l),
    });
    await post(record, null, "f.json");
    await post(
      { ...record, bugReports: [{ ...bug, at: AT(9), community: "named" }] },
      record,
      "f.json",
    );
    expect(calls).toEqual([]);
    expect(logs.filter((l) => l.includes("DISCORD_BUGS_WEBHOOK"))).toHaveLength(
      1,
    );
    expect(
      logs.filter((l) => l.includes("DISCORD_BOT_FEEDBACK_WEBHOOK")),
    ).toHaveLength(1);
    expect(logs.join("\n")).not.toContain("https://");
  });

  it("Paul, Nov 12: the Slack post names a signed-in reporter's Discord id, so the bug watch can tag them; the Discord posts don't", async () => {
    const SLACK = "https://hooks.slack.com/services/T0/B0/slacksecret";
    const DISCORD = "https://discord.com/api/webhooks/1/discordsecret";
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(url),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response("ok");
    }) as typeof fetch;
    const asked: string[] = [];
    const post = reportPoster({
      webhook: DISCORD,
      slackWebhook: SLACK,
      bugsWebhook: BUGS,
      discordIdOf: (id) => {
        asked.push(id);
        return id === "player-1" ? "266700000000000001" : null;
      },
      fetchImpl: fake,
      log: () => {},
    });
    const signedIn = {
      ...base,
      playerId: "player-1",
      playerName: "Ian",
      bugReports: [{ ...bug, community: "named" }],
    };
    expect(await post(signedIn, null, "f.json")).toBe(3);
    expect(asked).toEqual(["player-1"]);
    expect(calls.find((c) => c.url === SLACK)?.body["text"]).toContain(
      "from Ian (id 266700000000000001)",
    );
    for (const c of calls.filter((c) => c.url !== SLACK))
      expect(JSON.stringify(c.body)).not.toContain("266700000000000001");
    // No Discord id for the player: the post is as before.
    calls.length = 0;
    await post(
      { ...base, playerId: "player-2", playerName: "Paul", bugReports: [bug] },
      null,
      "f.json",
    );
    expect(calls.find((c) => c.url === SLACK)?.body["text"]).toContain(
      "*Report bug* · from Paul · Turn 6",
    );
  });
});

describe("the upload route posts to a fake webhook (#136)", () => {
  let servers: ReturnType<typeof createAppServer>[] = [];
  afterEach(() => {
    for (const s of servers) s.close();
    servers = [];
  });
  async function serve(reportsFetch: typeof fetch, slack?: string) {
    const recordsDir = mkdtempSync(join(tmpdir(), "gojisim-reports-"));
    const server = createAppServer({
      distDir: recordsDir,
      cardsDir: recordsDir,
      recordsDir,
      reportsWebhook: "https://discord.com/api/webhooks/1/secret",
      ...(slack ? { slackReportsWebhook: slack } : {}),
      reportsFetch,
      now: () => Date.UTC(2026, 9, 30, 12),
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    return (record: unknown) =>
      fetch(`http://localhost:${port}/api/games`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": "203.0.113.7",
        },
        body: JSON.stringify(record),
      });
  }

  it("each kind is posted once, a re-upload of the same game posts only what's new, and the file is named", async () => {
    const contents: string[] = [];
    const send = await serve((async (_u: unknown, init?: RequestInit) => {
      contents.push(
        (JSON.parse(String(init?.body)) as { content: string }).content,
      );
      return new Response(null, { status: 204 });
    }) as typeof fetch);
    const first = { ...base, bugReports: [bug], botFeedback: [bad] };
    expect((await send(first)).status).toBe(201);
    await vi.waitFor(() => expect(contents).toHaveLength(2));
    expect(contents[0]).toContain(`\`2026-10-30/${GAME}.json\` --at 35`);
    const again = { ...first, botFeedback: [bad, good], ideas: [idea], crash };
    expect((await send(again)).status).toBe(201);
    await vi.waitFor(() => expect(contents).toHaveLength(5));
    expect(contents.slice(2).map((c) => c.split(" ")[0])).toEqual([
      "**Good",
      "**Mailbox**",
      "**Crash**",
    ]);
    expect((await send(again)).status).toBe(201);
    await new Promise((r) => setTimeout(r, 50));
    expect(contents).toHaveLength(5);
    expect(contents.join("\n")).not.toContain("SECRET");
  });

  it("#146: the app server posts to SLACK_REPORTS_WEBHOOK too", async () => {
    const urls: string[] = [];
    const send = await serve(
      (async (url: string | URL | Request) => {
        urls.push(String(url));
        return new Response("ok");
      }) as typeof fetch,
      "https://hooks.slack.com/services/T/B/x",
    );
    expect((await send({ ...base, bugReports: [bug] })).status).toBe(201);
    await vi.waitFor(() => expect(urls).toHaveLength(2));
    expect(urls[1]).toBe("https://hooks.slack.com/services/T/B/x");
  });

  it("a webhook that hangs or fails never holds up or changes the upload's answer", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const hang = await serve(
        (() => new Promise<Response>(() => {})) as typeof fetch,
      );
      const started = Date.now();
      const res = await hang({ ...base, bugReports: [bug] });
      expect(res.status).toBe(201);
      expect(Date.now() - started).toBeLessThan(2000);
      const fail = await serve((async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch);
      expect((await fail({ ...base, bugReports: [bug] })).status).toBe(201);
      await vi.waitFor(() =>
        expect(warn).toHaveBeenCalledWith(
          "GojiSim: a Discord report post failed (TypeError).",
        ),
      );
    } finally {
      warn.mockRestore();
    }
  });
});

describe("#478 phase 2c: the Advisor's answers go to #gojisim-reports", () => {
  const advice = (answer: string, actionIndex: number, extra = {}) => ({
    actionIndex,
    player: "P1",
    turn: 3,
    pick: { type: "pass", player: "P1" },
    pickLabel: "You: Pass (Turn 3, Main phase)",
    alternatives: [],
    rules: [],
    answer,
    at: AT(actionIndex),
    ...extra,
  });
  const record = {
    ...base,
    playerId: "player-1",
    playerName: "Tester",
    classroomAdvice: [
      advice("agree", 1),
      advice("disagree", 2, {
        reason: "wrongCard",
        note: "play the larva",
        why: "No rule explains this move.",
      }),
      advice("wrongReason", 3, { note: "it stacks for the rank-up" }),
    ],
  };

  it("posts Disagree and right-move-wrong-reason answers once each, with the note, reason and Why; never Agree", () => {
    const posts = newReports(record, null);
    expect(posts.map((r) => r.kind)).toEqual([
      "Disagree",
      "Right move, wrong reason (reason gap)",
    ]);
    expect(posts[0]).toMatchObject({
      reporter: "Tester",
      when: "Turn 3",
      actionIndex: 2,
      move: "You: Pass (Turn 3, Main phase)",
      text: "(wrong card) play the larva\nWhy shown: No rule explains this move.",
    });
    expect(posts[1]?.text).toBe("it stacks for the rank-up");
    // The same game uploaded again posts nothing new.
    expect(newReports(record, record)).toEqual([]);
  });

  it("an unsigned game's answers post nothing", () => {
    const { playerId: _p, ...unsigned } = record;
    expect(newReports(unsigned, null)).toEqual([]);
  });
});

describe("#478 phase 3 (Paul, Dec 13): a Disagree posts to its deck's Discord channel", () => {
  const GENERAL = "111111111111111111";
  const RUSH = "222222222222222222";
  const config = JSON.stringify({
    general: GENERAL,
    decks: { "Kaiju Rush": RUSH, "Bad id": "not-a-channel" },
  });
  const disagree = (player: string, community?: string) => ({
    actionIndex: 5,
    player,
    turn: 3,
    pick: { type: "pass", player },
    pickLabel: "Pass",
    alternatives: [],
    rules: [],
    answer: "disagree",
    reason: "wrongCard",
    note: "play the larva",
    at: AT(5),
    ...(community ? { community } : {}),
  });
  const record = (player: string, community?: string) => ({
    ...base,
    playerId: "player-1",
    playerName: "Tester",
    classroomAdvice: [disagree(player, community)],
  });
  const fakeFetch = () => {
    const calls: {
      url: string;
      body: Record<string, unknown>;
      auth: string | null;
    }[] = [];
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(url),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        auth: new Headers(init?.headers).get("Authorization"),
      });
      return new Response("ok");
    }) as typeof fetch;
    return { calls, fake };
  };

  it("DISAGREE_CHANNELS: a fixed list of deck names (any case) to channel ids, else general; a bad id or bad JSON is left out", () => {
    const channels = disagreeChannelsFrom({ DISAGREE_CHANNELS: config });
    expect(disagreeChannel(channels, "Kaiju Rush")).toBe(RUSH);
    expect(disagreeChannel(channels, " kaiju rush ")).toBe(RUSH);
    expect(disagreeChannel(channels, "ESD01 official")).toBe(GENERAL);
    expect(disagreeChannel(channels, "Bad id")).toBe(GENERAL);
    expect(disagreeChannel(channels, undefined)).toBe(GENERAL);
    const log: string[] = [];
    const broken = disagreeChannelsFrom({ DISAGREE_CHANNELS: "{" }, (l) =>
      log.push(l),
    );
    expect(disagreeChannel(broken, "Kaiju Rush")).toBeNull();
    expect(log).toHaveLength(1);
    expect(disagreeChannel(disagreeChannelsFrom({}), "Kaiju Rush")).toBeNull();
  });

  it("the report carries the advised player's deck and the #214 choice; missing is not public", () => {
    expect(newReports(record("P2", "named"), null)[0]).toMatchObject({
      kind: "Disagree",
      community: "named",
      deck: "Kaiju Rush",
    });
    expect(newReports(record("P1"), null)[0]?.community).toBe("none");
  });

  it("posts by the bot token to the deck's channel (named or anonymous), with the deck's name only; not public posts nowhere in Discord", async () => {
    const channels = disagreeChannelsFrom({ DISAGREE_CHANNELS: config });
    const run = async (player: string, community?: string) => {
      const { calls, fake } = fakeFetch();
      const post = reportPoster({
        webhook: undefined,
        botToken: "TOKEN",
        disagreeChannels: channels,
        fetchImpl: fake,
        log: () => {},
      });
      await post(record(player, community), null, "f.json");
      return calls;
    };
    const named = await run("P2", "named");
    expect(named).toHaveLength(1);
    expect(named[0]?.url).toBe(
      `https://discord.com/api/v10/channels/${RUSH}/messages`,
    );
    expect(named[0]?.auth).toBe("Bot TOKEN");
    expect(named[0]?.body).toMatchObject({ allowed_mentions: { parse: [] } });
    const text = String(named[0]?.body["content"]);
    expect(text).toContain("**Disagree** · from Tester · Turn 3");
    expect(text).toContain("Kaiju Rush");
    expect(text).toContain("play the larva");
    for (const secret of ["SECRET", "f.json", GAME])
      expect(text, secret).not.toContain(secret);
    // Anonymous: no name; a deck not on the list goes to general.
    const anon = await run("P1", "anonymous");
    expect(anon[0]?.url).toContain(`/channels/${GENERAL}/`);
    expect(String(anon[0]?.body["content"])).not.toContain("Tester");
    // Not public, or no choice saved: no Discord post.
    expect(await run("P2", "none")).toHaveLength(0);
    expect(await run("P2")).toHaveLength(0);
  });

  it("without the token or the list, nothing posts and one line is logged", async () => {
    const log: string[] = [];
    const { calls, fake } = fakeFetch();
    const post = reportPoster({
      webhook: undefined,
      botToken: "TOKEN",
      fetchImpl: fake,
      log: (l) => log.push(l),
    });
    await post(record("P2", "named"), null, "f.json");
    await post(record("P2", "named"), null, "g.json");
    expect(calls).toHaveLength(0);
    expect(log.filter((l) => l.includes("DISAGREE_CHANNELS"))).toHaveLength(1);
  });
});

describe("#478 phase 4: a head to head Advisor answer posts like a Kaiju Classroom one", () => {
  it("the record index.ts builds (just the answer, against none) gives one Disagree with the advised player's deck", () => {
    const base = {
      gameId: GAME,
      playerId: "player-1",
      playerName: "Tester",
      deckNames: { P1: "Kaiju Rush", P2: "ESD01 official" },
      h2h: true,
    };
    const entry = {
      actionIndex: 4,
      player: "P1",
      turn: 2,
      pick: { type: "pass", player: "P1" },
      pickLabel: "You: Pass",
      alternatives: [],
      rules: [],
      answer: "disagree",
      reason: "wrongZone",
      note: "zone 2",
      community: "named",
      at: AT(9),
    };
    const posts = newReports(
      { ...base, classroomAdvice: [entry] },
      { ...base, classroomAdvice: [] },
    );
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      kind: "Disagree",
      reporter: "Tester",
      community: "named",
      deck: "Kaiju Rush",
    });
    // No bot in the game: the community post names the deck, not a bot level.
    expect(communityMessage(posts[0]!, null, posts[0]?.deck ?? null)).toBe(
      "**Disagree** · from Tester · Turn 2 · Kaiju Rush\n> (wrong zone) zone 2",
    );
  });
});

describe("#478 phase 4: a head to head answer from a private-set game is never posted", () => {
  const advice = (card: string) => ({
    gameId: GAME,
    playerId: "player-1",
    playerName: "Tester",
    deckNames: { P1: "A", P2: "B" },
    decks: [
      { id: "P1", monsterDeck: [{ deckCardNumber: card }], mainDeck: [] },
    ],
    entry: { answer: "disagree" },
  });

  it("a public card's game is posted as just that answer; a card not in the public data posts nothing", () => {
    expect(adviceRecords(advice("ESD01-001"))?.record).toMatchObject({
      classroomAdvice: [{ answer: "disagree" }],
    });
    expect(adviceRecords(advice("ZZZ99-001"))).toBeNull();
  });
});
