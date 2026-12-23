import { describe, expect, it, vi } from "vitest";
import {
  type ApiChannel,
  type ApiMessage,
  digestChannels,
  discordClient,
  snowflakeAt,
} from "../src/discordApi";
import {
  BOT_TAG,
  EMBED_MAX,
  embedText,
  messageLines,
  sections,
  slackMessages,
} from "../src/digest";
import { markedChannels } from "../src/digestMain";
import { runDigest } from "../src/digestRun";

// Made-up server, names and messages (#140): recorded answers in Discord's API shape.

const NOW = Date.UTC(2026, 9, 31, 13, 0);
const HOUR = 3600_000;
const id = (ms: number, n = 0) =>
  (BigInt(snowflakeAt(ms)) + BigInt(n)).toString();
const user = (name: string, uid = name) => ({
  id: uid,
  username: name.toLowerCase(),
  global_name: name,
});

const CHANNELS: ApiChannel[] = [
  { id: "cat-info", type: 4, name: "INFO" },
  { id: "cat-staff", type: 4, name: "Staff" },
  { id: "cat-community", type: 4, name: "Community" },
  { id: "rules", type: 0, name: "rules", parent_id: "cat-info" },
  { id: "reports", type: 0, name: "reports", parent_id: "cat-staff" },
  { id: "general", type: 0, name: "general", parent_id: "cat-community" },
  { id: "bugs", type: 15, name: "bug-forum", parent_id: "cat-community" },
  { id: "voice", type: 2, name: "Voice", parent_id: "cat-community" },
];

const msg = (
  over: Partial<ApiMessage> & { id: string; author: ApiMessage["author"] },
): ApiMessage => ({
  type: 0,
  timestamp: new Date(
    Number((BigInt(over.id) >> 22n) + 1420070400000n),
  ).toISOString(),
  content: "",
  ...over,
});

const OLD = msg({
  id: id(NOW - 30 * HOUR),
  author: user("Rodan"),
  content: "from yesterday morning",
});
const HELLO = msg({
  id: id(NOW - 5 * HOUR),
  author: user("Mothra Fan", "1001"),
  content:
    "Space Beam <:beam:123> looks off <@1002> @everyone https://example.com/shot",
  mentions: [user("Kiryu", "1002")],
  attachments: [
    { filename: "shot.png", url: "https://cdn.example.com/shot.png" },
  ],
});
const REPLY = msg({
  id: id(NOW - 4 * HOUR),
  type: 19,
  author: user("Kiryu", "1002"),
  content: "same here <script>",
  message_reference: { message_id: HELLO.id },
  referenced_message: HELLO,
});
const THREAD: ApiChannel = {
  id: "t1",
  type: 11,
  name: "Bot froze on turn 3",
  parent_id: "bugs",
};
const IN_THREAD = msg({
  id: id(NOW - 2 * HOUR),
  author: user("Anguirus"),
  content: "it froze after Counter",
});

/** A fake Discord: answers by path; records every request's method and path. */
function fakeDiscord(answers: Record<string, unknown>) {
  const calls: { method: string; path: string }[] = [];
  const fetchImpl = vi.fn(
    async (url: string | URL | Request, init?: RequestInit) => {
      const path = String(url).replace("https://discord.com/api/v10", "");
      calls.push({ method: init?.method ?? "GET", path });
      const key = Object.keys(answers).find((k) => path.startsWith(k));
      if (!key) return new Response("[]", { status: 404 });
      return new Response(JSON.stringify(answers[key]));
    },
  );
  return {
    get: discordClient(
      "bot-token",
      fetchImpl as unknown as typeof fetch,
      async () => {},
    ),
    calls,
    fetchImpl,
  };
}

describe("Discord digest (#140)", () => {
  it("Paul, Nov 15: reads every category's text, announcement and forum channels, STAFF and INFO included, in Discord's order; never a voice channel", () => {
    expect(
      digestChannels(CHANNELS).map((c) => [c.category, c.channel.id]),
    ).toEqual([
      ["INFO", "rules"],
      ["Staff", "reports"],
      ["Community", "general"],
      ["Community", "bugs"],
    ]);
    // By position: categories, then the channels within each; one outside a category first.
    const ordered: ApiChannel[] = [
      { id: "c2", type: 4, name: "Deck Guides", position: 2 },
      { id: "c1", type: 4, name: "Community", position: 1 },
      { id: "b", type: 0, name: "b", parent_id: "c1", position: 2 },
      { id: "a", type: 0, name: "a", parent_id: "c1", position: 1 },
      { id: "wrangler", type: 0, name: "wrangler", parent_id: "c2" },
      { id: "lobby", type: 0, name: "lobby" },
    ];
    expect(digestChannels(ordered).map((c) => c.channel.id)).toEqual([
      "lobby",
      "a",
      "b",
      "wrangler",
    ]);
  });

  it("Paul, Nov 15: a channel the bot's role can't see (403) is skipped and counted, not a failed run", async () => {
    const after = snowflakeAt(NOW - 24 * HOUR);
    const { get } = fakeDiscord({
      "/guilds/g1/channels": CHANNELS,
      "/guilds/g1/threads/active": { threads: [] },
      "/channels/general/threads/archived": { threads: [] },
      "/channels/bugs/threads/archived": { threads: [] },
      [`/channels/general/messages?after=${after}`]: [HELLO],
    });
    const logs: string[] = [];
    const sent = await runDigest({
      get,
      guildId: "g1",
      hours: 24,
      now: NOW,
      post: async () => 200,
      log: (l) => logs.push(l),
    });
    expect(sent).toBe(1);
    // rules and reports answer 404 in the fake (their archived threads too): skipped, counted.
    expect(logs[0]).toBe(
      "4 channels in 3 categories, 0 threads, 1 new messages in the last 24 h (0 already posted); 2 not readable by the bot, skipped.",
    );
  });

  it("Paul, Nov 15: the digest is grouped by category, its heading over the first channel with news", () => {
    const out = sections([
      {
        channel: CHANNELS[5]!,
        category: "Community",
        messages: [HELLO],
        threads: [],
      },
      {
        channel: CHANNELS[6]!,
        category: "Community",
        messages: [REPLY],
        threads: [],
      },
      {
        channel: CHANNELS[4]!,
        category: "Staff",
        messages: [HELLO],
        threads: [],
      },
    ]);
    expect(out.map((s) => s.slice(0, 2))).toEqual([
      ["*COMMUNITY*", "*#general* (`general`)"],
      ["*#bug-forum* (`bugs`)", expect.any(String)],
      ["*STAFF*", "*#reports* (`reports`)"],
    ]);
  });

  it("Paul, Dec 11: a private channel's lines all carry its label ([private-set]); the others don't", () => {
    const out = sections(
      [
        {
          channel: CHANNELS[5]!,
          category: "Community",
          messages: [HELLO],
          threads: [],
        },
        {
          channel: CHANNELS[6]!,
          category: "Community",
          messages: [REPLY],
          threads: [],
        },
      ],
      "",
      new Map([[CHANNELS[6]!.id, "private-set"]]),
    );
    const plain = out[0]!.join("\n");
    expect(plain).not.toContain("[private-set]");
    const [heading, ...lines] = out[1]!;
    expect(heading).toMatch(/^\[private-set\] \*#/);
    for (const line of lines.join("\n").split("\n"))
      expect(line.startsWith("[private-set] ")).toBe(true);
  });

  it("Paul, Dec 11: the label's channel id comes only from the DISCORD_PRIVATE_SET_CHANNEL_ID variable", () => {
    expect(markedChannels({})).toEqual(new Map());
    expect(
      markedChannels({ DISCORD_PRIVATE_SET_CHANNEL_ID: "not-an-id" }),
    ).toEqual(new Map());
    expect(
      markedChannels({
        DISCORD_PRIVATE_SET_CHANNEL_ID: " 123456789012345678 ",
      }),
    ).toEqual(new Map([["123456789012345678", "private-set"]]));
  });

  it("Paul, Nov 15: with the server's id, each message links to itself (a thread reply inside its thread), and a thread's header shows its id", () => {
    const out = sections(
      [
        {
          channel: CHANNELS[5]!,
          category: "Community",
          messages: [HELLO],
          threads: [{ thread: THREAD, messages: [IN_THREAD] }],
        },
      ],
      "g1",
    );
    const text = out.flat().join("\n");
    expect(text).toContain(
      `(Oct 31, 08:00 UTC) <https://discord.com/channels/g1/general/${HELLO.id}>: `,
    );
    expect(text).toContain(
      `<https://discord.com/channels/g1/${THREAD.id}/${IN_THREAD.id}>`,
    );
    expect(text).toContain(`_Thread: Bot froze on turn 3_ (\`${THREAD.id}\`)`);
    // Without the server's id, no links (as before).
    expect(
      sections([{ channel: CHANNELS[5]!, messages: [HELLO], threads: [] }])
        .flat()
        .join("\n"),
    ).not.toContain("discord.com/channels");
  });

  it("a message shows author, time and cleaned text with links; a reply its parent's author and first 80 characters; attachments as links; nothing can mention", () => {
    expect(messageLines(HELLO)).toEqual([
      "*Mothra Fan* (Oct 31, 08:00 UTC): Space Beam :beam: looks off @Kiryu @everyone https://example.com/shot",
      "  📎 <https://cdn.example.com/shot.png|shot.png>",
    ]);
    const lines = messageLines(REPLY);
    expect(lines[0]).toBe(
      "↳ replying to Mothra Fan: Space Beam :beam: looks off @Kiryu @everyone https://example.com/shot",
    );
    const long = msg({
      id: id(NOW - HOUR, 7),
      author: user("Long"),
      content: "x".repeat(200),
    });
    const toLong = msg({
      id: id(NOW - HOUR, 8),
      type: 19,
      author: user("B"),
      content: "ok",
      referenced_message: long,
      message_reference: { message_id: long.id },
    });
    expect(messageLines(toLong)[0]).toBe(
      `↳ replying to Long: ${"x".repeat(80)}`,
    );
    const orphan = msg({
      id: id(NOW - HOUR, 9),
      type: 19,
      author: user("C"),
      content: "?",
      referenced_message: null,
      message_reference: { message_id: "1" },
    });
    expect(messageLines(orphan)[0]).toBe("↳ replying to a message that's gone");
    expect(lines[1]).toContain("same here &lt;script&gt;");
  });

  it("#766 (R-102): a bot's post (GojiCard's card info, an embed with no text) is kept and marked (bot), its embed on one line, cut at 600 characters", () => {
    const card = msg({
      id: id(NOW - HOUR, 10),
      author: { ...user("GojiCard", "2001"), bot: true },
      embeds: [
        {
          title: "Godzilla Landing <b>",
          description: "Advance the opponent's\nmonster card by 1 zone.",
          fields: [{ name: "Type", value: "Strategy" }],
          footer: { text: "EBP01-030" },
        },
      ],
    });
    const lines = messageLines(card);
    expect(lines[0]).toBe(`*GojiCard* ${BOT_TAG} (Oct 31, 12:00 UTC): `);
    expect(lines[1]).toBe(
      "  ▸ Godzilla Landing &lt;b&gt; | Advance the opponent's monster card by 1 zone. | Type: Strategy | EBP01-030",
    );
    const joined = sections([
      { channel: CHANNELS[5]!, messages: [card], threads: [] },
    ])
      .flat()
      .join("\n");
    expect(joined).toContain("GojiCard");
    // A person's message isn't tagged; an empty embed alone isn't kept.
    expect(messageLines(HELLO)[0]).not.toContain(BOT_TAG);
    expect(
      sections([
        {
          channel: CHANNELS[5]!,
          messages: [{ ...card, embeds: [{}] }],
          threads: [],
        },
      ]).flat(),
    ).toEqual([]);
    expect(embedText({ description: "y".repeat(700) })).toBe(
      `${"y".repeat(EMBED_MAX)}…`,
    );
  });

  it("the 24-hour window: `after` is the snowflake 24 h back, so yesterday's morning is left out; threads included; GET only", async () => {
    const after = snowflakeAt(NOW - 24 * HOUR);
    const { get, calls } = fakeDiscord({
      "/guilds/g1/channels": CHANNELS,
      "/guilds/g1/threads/active": {
        threads: [
          THREAD,
          { id: "t-staff", type: 11, name: "staff talk", parent_id: "reports" },
        ],
      },
      "/channels/general/threads/archived": { threads: [] },
      "/channels/bugs/threads/archived": { threads: [] },
      "/channels/rules/threads/archived": { threads: [] },
      "/channels/reports/threads/archived": { threads: [] },
      "/channels/rules/": [],
      "/channels/reports/": [],
      [`/channels/general/messages?after=${after}`]: [REPLY, HELLO],
      [`/channels/t1/messages?after=${after}`]: [IN_THREAD],
      "/channels/t-staff/": [],
    });
    const posts: string[] = [];
    const logs: string[] = [];
    const sent = await runDigest({
      get,
      guildId: "g1",
      hours: 24,
      now: NOW,
      post: async (t) => (posts.push(t), 200),
      log: (l) => logs.push(l),
    });
    expect(sent).toBe(1);
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    // Paul, Nov 15: STAFF and INFO are read too.
    expect(calls.some((c) => c.path.includes("/channels/reports/"))).toBe(true);
    expect(calls.some((c) => c.path.includes("/channels/rules/"))).toBe(true);
    const text = posts.join("\n");
    expect(text).toContain("*#general*");
    expect(text.indexOf("Mothra Fan")).toBeLessThan(text.indexOf("same here"));
    expect(text).toContain("_Thread: Bot froze on turn 3_");
    expect(text).toContain(">*Anguirus*");
    expect(text).not.toContain(OLD.content ?? "x");
    // The log: counts only.
    expect(logs).toEqual([
      "4 channels in 3 categories, 2 threads, 3 new messages in the last 24 h (0 already posted).",
      "Posted 1 of 1 Slack messages.",
    ]);
    for (const secretish of [
      "Mothra",
      "Kiryu",
      "Space Beam",
      "froze",
      "bot-token",
      "example.com",
    ])
      expect(logs.join("\n")).not.toContain(secretish);
  });

  it("#148: every 3 hours with a 10-minute overlap; a message an earlier run posted is never posted twice", async () => {
    const after = snowflakeAt(NOW - 3 * HOUR - 10 * 60_000);
    const inOverlap = msg({
      id: id(NOW - 3 * HOUR - 5 * 60_000),
      author: user("Late"),
      content: "posted last run",
    });
    const answers = {
      "/guilds/g1/channels": CHANNELS,
      "/guilds/g1/threads/active": { threads: [] },
      "/channels/general/threads/archived": { threads: [] },
      "/channels/bugs/threads/archived": { threads: [] },
      "/channels/rules/threads/archived": { threads: [] },
      "/channels/reports/threads/archived": { threads: [] },
      "/channels/rules/": [],
      "/channels/reports/": [],
      [`/channels/general/messages?after=${after}`]: [HELLO, inOverlap],
    };
    const old = id(NOW - 50 * HOUR);
    const seen = new Set([inOverlap.id, old]);
    const posts: string[] = [];
    const logs: string[] = [];
    const run = (s: Set<string>, status = 200) =>
      runDigest({
        get: fakeDiscord(answers).get,
        guildId: "g1",
        hours: 3,
        overlapMinutes: 10,
        seen: s,
        now: NOW,
        post: async (t) => (posts.push(t), status),
        log: (l) => logs.push(l),
      });
    expect(await run(seen)).toBe(1);
    expect(posts.join("\n")).toContain("Mothra Fan");
    expect(posts.join("\n")).not.toContain("posted last run");
    expect(logs[0]).toBe(
      "4 channels in 3 categories, 0 threads, 1 new messages in the last 3 h (1 already posted).",
    );
    // HELLO is now seen; the 50-hour-old id is dropped.
    expect([...seen].sort()).toEqual([HELLO.id, inOverlap.id].sort());
    // The next run over the same window posts nothing.
    posts.length = 0;
    expect(await run(seen)).toBe(0);
    expect(posts).toEqual([]);
    // A failed post marks nothing, so the next run tries again.
    const fresh = new Set<string>();
    expect(await run(fresh, 500)).toBe(0);
    expect(fresh.size).toBe(0);
    process.exitCode = 0;
  });

  it("an empty day posts nothing", async () => {
    const { get } = fakeDiscord({
      "/guilds/g1/channels": CHANNELS,
      "/guilds/g1/threads/active": { threads: [] },
      "/channels/general/threads/archived": { threads: [] },
      "/channels/bugs/threads/archived": { threads: [] },
      "/channels/rules/threads/archived": { threads: [] },
      "/channels/reports/threads/archived": { threads: [] },
      "/channels/rules/": [],
      "/channels/reports/": [],
      "/channels/general/messages": [],
    });
    const post = vi.fn(async () => 200);
    const logs: string[] = [];
    expect(
      await runDigest({
        get,
        guildId: "g1",
        hours: 24,
        now: NOW,
        post,
        log: (l) => logs.push(l),
      }),
    ).toBe(0);
    expect(post).not.toHaveBeenCalled();
    expect(logs.at(-1)).toBe("Nothing new: no digest posted.");
  });

  it("splits across Slack messages under the limit, repeating a carried section's heading", () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      msg({
        id: id(NOW - HOUR, i),
        author: user(`Tester${i}`),
        content: `note ${i} ${"words ".repeat(20)}`,
      }),
    );
    const texts = slackMessages(
      "*Digest*",
      sections([
        { channel: CHANNELS[5] as ApiChannel, messages: many, threads: [] },
      ]),
      1500,
    );
    expect(texts.length).toBeGreaterThan(3);
    for (const t of texts) expect(t.length).toBeLessThanOrEqual(1500);
    expect(texts[0]?.startsWith("*Digest*\n\n*#general* (`general`)\n")).toBe(
      true,
    );
    expect(texts[1]?.startsWith("*#general* (`general`) (continued)\n")).toBe(
      true,
    );
    expect(texts.join("\n").match(/Tester\d+\*/g)).toHaveLength(60);
    // One block too long for any message is cut.
    const huge = msg({
      id: id(NOW - HOUR, 99),
      author: user("Big"),
      content: "z".repeat(5000),
    });
    const cut = slackMessages(
      "*D*",
      sections([
        { channel: CHANNELS[5] as ApiChannel, messages: [huge], threads: [] },
      ]),
      1500,
    );
    expect(cut.every((t) => t.length <= 1500)).toBe(true);
    expect(cut.join("")).toContain("…");
  });

  it("pages through more than 100 messages, waits out a 429, and refuses anything but GET", async () => {
    const page1 = Array.from({ length: 100 }, (_, i) =>
      msg({
        id: id(NOW - 3 * HOUR, 200 - i),
        author: user("A"),
        content: `m${200 - i}`,
      }),
    );
    const page2 = [
      msg({ id: id(NOW - 3 * HOUR, 300), author: user("A"), content: "last" }),
    ];
    let n = 0;
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      n++;
      if (n === 1)
        return new Response(JSON.stringify({ retry_after: 0.01 }), {
          status: 429,
        });
      return new Response(
        JSON.stringify(
          String(url).includes(`after=${id(NOW - 3 * HOUR, 200)}`)
            ? page2
            : page1,
        ),
      );
    });
    const sleep = vi.fn(async () => {});
    const get = discordClient("t", fetchImpl as unknown as typeof fetch, sleep);
    const { messagesAfter } = await import("../src/discordApi");
    const all = await messagesAfter(
      get,
      "general",
      snowflakeAt(NOW - 24 * HOUR),
    );
    expect(all).toHaveLength(101);
    expect(all.at(-1)?.content).toBe("last");
    expect(sleep).toHaveBeenCalledWith(10);
    for (const call of fetchImpl.mock.calls)
      expect((call as unknown[])[1]).toMatchObject({ method: "GET" });
  });
});
