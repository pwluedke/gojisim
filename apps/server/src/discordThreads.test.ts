import { describe, expect, it, vi } from "vitest";
import { createChallengeThreads, resultLine } from "./discordThreads";

const T = {
  gameId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  guildId: "g1",
  channelId: "c1",
  messageId: "m1",
  players: [
    { id: "1001", name: "Paul" },
    { id: "1002", name: "Ian" },
  ],
  type: "casual",
  url: "https://sim.example/online/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
};

/** A fake Discord: answers each call in turn from `answers` (status, body), and records them. */
function fake(answers: [number, object?][]) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({
      url: url.replace("https://discord.com/api/v10", ""),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const [status, body] = answers.shift() ?? [200, {}];
    return new Response(JSON.stringify(body ?? {}), { status });
  });
  const logs: string[] = [];
  const threads = createChallengeThreads({
    botToken: "tok",
    fetchImpl: fetchImpl as unknown as typeof fetch,
    log: (l) => logs.push(l),
  });
  return { threads, calls, logs };
}

describe("#605 challenge threads", () => {
  it("Accept opens a private thread named for the players, adds both, and posts the Play link", async () => {
    const { threads, calls } = fake([[201, { id: "t1" }]]);
    expect(await threads.open(T)).toBe(true);
    expect(calls[0]).toMatchObject({
      url: "/channels/c1/threads",
      method: "POST",
      body: { name: "Paul vs Ian", type: 12 },
    });
    expect(calls.slice(1, 3).map((c) => `${c.method} ${c.url}`)).toEqual([
      "PUT /channels/t1/thread-members/1001",
      "PUT /channels/t1/thread-members/1002",
    ]);
    expect(calls[3]?.url).toBe("/channels/t1/messages");
    expect(String((calls[3]?.body as { content: string }).content)).toContain(
      T.url,
    );
    expect(threads.threads.get(T.gameId)).toBe("t1");
  });

  it("where a private thread is refused, a public thread off the challenge message", async () => {
    const { threads, calls, logs } = fake([[403], [201, { id: "t2" }]]);
    expect(await threads.open(T)).toBe(true);
    expect(calls[1]).toMatchObject({
      url: "/channels/c1/messages/m1/threads",
      method: "POST",
    });
    expect(logs[0]).toContain("403");
  });

  it("no thread in a DM, or when Discord refuses both: today's behaviour, and a log line with no message text", async () => {
    const dm = fake([]);
    expect(await dm.threads.open({ ...T, guildId: null })).toBe(false);
    expect(dm.calls).toEqual([]);
    const refused = fake([[403], [403]]);
    expect(await refused.threads.open(T)).toBe(false);
    expect(refused.logs.join(" ")).not.toContain(T.url);
    expect(refused.threads.threads.size).toBe(0);
  });

  it("the game's result is posted in the thread, then the thread is archived", async () => {
    const { threads, calls } = fake([[201, { id: "t1" }]]);
    await threads.open(T);
    calls.length = 0;
    await threads.ended(
      T.gameId,
      resultLine({ winner: "Ian", reason: "invasion", turns: 9 }),
    );
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST /channels/t1/messages",
      "PATCH /channels/t1",
    ]);
    expect(calls[0]?.body).toMatchObject({
      content: "Ian won in 9 turns. GG!",
    });
    expect(calls[1]?.body).toEqual({ archived: true });
    expect(threads.threads.size).toBe(0);
  });

  it("a game nobody opened in 30 minutes: a note, then archived; an unknown game does nothing", async () => {
    const { threads, calls } = fake([[201, { id: "t1" }]]);
    await threads.open(T);
    calls.length = 0;
    await threads.dropped(T.gameId);
    expect(String((calls[0]?.body as { content: string }).content)).toContain(
      "30 minutes",
    );
    expect(calls[1]?.body).toEqual({ archived: true });
    calls.length = 0;
    await threads.dropped("no-such-game");
    expect(calls).toEqual([]);
  });

  it("result lines: a win, a concession, a claim, a draw and an abandoned game", () => {
    expect(resultLine({ winner: "Paul", reason: "invasion", turns: 7 })).toBe(
      "Paul won in 7 turns. GG!",
    );
    expect(
      resultLine({ winner: "Paul", reason: "concession", turns: 7 }),
    ).toContain("(concession)");
    expect(resultLine({ winner: "Paul", reason: "claim", turns: 7 })).toContain(
      "the other player left",
    );
    expect(resultLine({ winner: null, reason: "draw", turns: 7 })).toContain(
      "draw",
    );
    expect(
      resultLine({ winner: null, reason: "abandoned", turns: 7 }),
    ).toContain("abandoned");
  });
});
