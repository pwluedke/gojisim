import { describe, expect, it, vi } from "vitest";
import {
  CATEGORY_NAME,
  MAX_AGE_MS,
  createVoiceTables,
  snowflakeTime,
} from "./discordTables";
import { createChallengeThreads } from "./discordThreads";

/** A snowflake id made at `ms` (Discord's epoch is 2015-01-01). */
function idAt(ms: number, n = 0): string {
  return ((BigInt(ms - 1_420_070_400_000) << 22n) + BigInt(n)).toString();
}

const NOW = Date.UTC(2026, 11, 20, 20);
const ALL = String(1n | (1n << 4n)); // Create Invite + Manage Channels

/**
 * A fake Discord by route: `routes["METHOD /path"]` answers [status, body]; anything else 200 {}.
 * Records every call.
 */
function fake(routes: Record<string, [number, unknown?]> = {}) {
  const calls: { key: string; body: unknown }[] = [];
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url.replace("https://discord.com/api/v10", "")}`;
    calls.push({
      key,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const [status, body] = routes[key] ?? [200, {}];
    return new Response(JSON.stringify(body ?? {}), { status });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

const PERMS: Record<string, [number, unknown?]> = {
  "GET /users/@me": [200, { id: "bot" }],
  "GET /guilds/g1/members/bot": [200, { roles: ["r1"] }],
  "GET /guilds/g1/roles": [
    200,
    [
      { id: "g1", permissions: "0" },
      { id: "r1", permissions: ALL },
    ],
  ],
};
const WITH_CATEGORY: Record<string, [number, unknown?]> = {
  ...PERMS,
  "GET /guilds/g1/channels": [
    200,
    [{ id: "cat1", type: 4, name: CATEGORY_NAME }],
  ],
  "POST /guilds/g1/channels": [201, { id: "v1" }],
};
const GAME = {
  gameId: "game-1",
  guildId: "g1",
  players: [{ name: "Paul" }, { name: "Ian" }],
};

describe("voice tables (Paul, Dec 20)", () => {
  it("makes 'Table: Paul vs Ian' under the Game tables category and answers the Activity invite", async () => {
    const { fetchImpl, calls } = fake({
      ...WITH_CATEGORY,
      "POST /channels/v1/invites": [200, { code: "abc" }],
    });
    const logs: string[] = [];
    const tables = createVoiceTables({
      botToken: "tok",
      applicationId: "app1",
      fetchImpl,
      log: (l) => logs.push(l),
    });
    expect(await tables.open(GAME)).toBe("https://discord.gg/abc");
    const made = calls.find((c) => c.key === "POST /guilds/g1/channels");
    expect(made?.body).toEqual({
      name: "Table: Paul vs Ian",
      type: 2,
      parent_id: "cat1",
    });
    expect(
      calls.find((c) => c.key === "POST /channels/v1/invites")?.body,
    ).toMatchObject({ target_type: 2, target_application_id: "app1" });
    expect(tables.tables.get("game-1")).toEqual({
      guildId: "g1",
      channelId: "v1",
    });
    expect(logs).toEqual([]);
  });

  it("without the app id (Activity off), the plain channel link and no invite", async () => {
    const { fetchImpl, calls } = fake(WITH_CATEGORY);
    const tables = createVoiceTables({ botToken: "tok", fetchImpl });
    expect(await tables.open(GAME)).toBe("https://discord.com/channels/g1/v1");
    expect(calls.some((c) => c.key.includes("/invites"))).toBe(false);
  });

  it("a refused Activity invite falls back to the channel link", async () => {
    const { fetchImpl } = fake({
      ...WITH_CATEGORY,
      "POST /channels/v1/invites": [403],
    });
    const logs: string[] = [];
    const tables = createVoiceTables({
      botToken: "tok",
      applicationId: "app1",
      fetchImpl,
      log: (l) => logs.push(l),
    });
    expect(await tables.open(GAME)).toBe("https://discord.com/channels/g1/v1");
    expect(logs.join()).toContain("403");
  });

  it("makes the category once when the server has none", async () => {
    let n = 0;
    const { fetchImpl, calls } = fake({
      ...PERMS,
      "GET /guilds/g1/channels": [200, []],
    });
    const wrapped = (async (url: string, init?: RequestInit) => {
      if (init?.method === "POST" && url.endsWith("/guilds/g1/channels")) {
        await fetchImpl(url, init);
        n++;
        return new Response(
          JSON.stringify({ id: n === 1 ? "cat9" : `v${n}` }),
          {
            status: 201,
          },
        );
      }
      return fetchImpl(url, init);
    }) as typeof fetch;
    const tables = createVoiceTables({ botToken: "tok", fetchImpl: wrapped });
    await tables.open(GAME);
    await tables.open({ ...GAME, gameId: "game-2" });
    const posts = calls
      .filter((c) => c.key === "POST /guilds/g1/channels")
      .map((c) => c.body as { type: number; parent_id?: string });
    expect(posts.map((b) => b.type)).toEqual([4, 2, 2]);
    expect(posts.slice(1).every((b) => b.parent_id === "cat9")).toBe(true);
  });

  it("names the missing permissions once, and a refused channel leaves the challenge as it was", async () => {
    const { fetchImpl } = fake({
      ...WITH_CATEGORY,
      "GET /guilds/g1/roles": [200, [{ id: "g1", permissions: "0" }]],
      "POST /guilds/g1/channels": [403],
    });
    const logs: string[] = [];
    const tables = createVoiceTables({
      botToken: "tok",
      fetchImpl,
      log: (l) => logs.push(l),
    });
    expect(await tables.open(GAME)).toBeNull();
    expect(await tables.open({ ...GAME, gameId: "game-2" })).toBeNull();
    expect(logs.filter((l) => l.includes("need"))).toEqual([
      "GojiSim: voice tables need Manage Channels and Create Invite for ChallengeBot's role",
    ]);
    expect(logs.some((l) => l.includes("tok"))).toBe(false);
  });

  it("the game's end deletes its table, once", async () => {
    const { fetchImpl, calls } = fake(WITH_CATEGORY);
    const tables = createVoiceTables({ botToken: "tok", fetchImpl });
    await tables.open(GAME);
    await tables.close("game-1");
    await tables.close("game-1");
    expect(calls.filter((c) => c.key === "DELETE /channels/v1")).toHaveLength(
      1,
    );
    expect(tables.tables.size).toBe(0);
  });

  it("the sweep deletes only tables older than 3 hours in the category", async () => {
    const old = idAt(NOW - MAX_AGE_MS - 60_000, 1);
    const fresh = idAt(NOW - 60_000, 2);
    const other = idAt(NOW - MAX_AGE_MS - 60_000, 3);
    const elsewhere = idAt(NOW - MAX_AGE_MS - 60_000, 4);
    const list = [
      { id: "cat1", type: 4, name: CATEGORY_NAME },
      { id: old, type: 2, name: "Table: A vs B", parent_id: "cat1" },
      { id: fresh, type: 2, name: "Table: C vs D", parent_id: "cat1" },
      { id: other, type: 2, name: "Lounge", parent_id: "cat1" },
      { id: elsewhere, type: 2, name: "Table: E vs F", parent_id: "x" },
    ];
    const { fetchImpl, calls } = fake({
      ...WITH_CATEGORY,
      "GET /guilds/g1/channels": [200, list],
    });
    const tables = createVoiceTables({
      botToken: "tok",
      fetchImpl,
      now: () => NOW,
    });
    await tables.open(GAME); // learns the category
    await tables.sweep();
    expect(
      calls.filter((c) => c.key.startsWith("DELETE")).map((c) => c.key),
    ).toEqual([`DELETE /channels/${old}`]);
  });

  it("snowflake ids carry their creation time", () => {
    expect(snowflakeTime(idAt(NOW))).toBe(NOW);
  });

  it("the challenge thread posts the table link, and the game's end deletes the table", async () => {
    const { fetchImpl, calls } = fake({
      ...WITH_CATEGORY,
      "POST /channels/c1/threads": [201, { id: "t1" }],
    });
    const tables = createVoiceTables({ botToken: "tok", fetchImpl });
    const threads = createChallengeThreads({
      botToken: "tok",
      fetchImpl,
      tables,
    });
    await threads.open({
      gameId: "game-1",
      guildId: "g1",
      channelId: "c1",
      messageId: "m1",
      players: [
        { id: "1001", name: "Paul" },
        { id: "1002", name: "Ian" },
      ],
      type: "casual",
      url: "https://sim.example/online/game-1",
    });
    const post = calls.find((c) => c.key === "POST /channels/t1/messages");
    expect((post?.body as { content: string }).content).toContain(
      "Voice table (join to talk and play together): https://discord.com/channels/g1/v1",
    );
    await threads.ended("game-1", "Paul won on turn 9.");
    expect(calls.some((c) => c.key === "DELETE /channels/v1")).toBe(true);
  });
});
