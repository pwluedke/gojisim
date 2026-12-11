import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppServer } from "./index";
import {
  chunks,
  createPrivateFeedback,
  inDevRecipient,
  readSetFlags,
} from "./privateFeedback";

// A made-up custom set (`ZZZ`); no real set's names or numbers in this public repo.
const CHANNEL = "123456789012345678";
const card = (n: string) => ({
  cardNumber: n,
  deckCardNumber: n,
  name: `Card ${n}`,
});

function privateRepo(status: string, feedbackTo = CHANNEL) {
  const dir = mkdtempSync(join(tmpdir(), "private-set-"));
  const data = join(dir, "packages", "cards", "data");
  mkdirSync(data, { recursive: true });
  writeFileSync(
    join(data, "private-cards.json"),
    JSON.stringify([
      { deckCardNumber: "ZZZ-001", set: "ZZZ", name: "Test Monster" },
      { deckCardNumber: "ZZZ-010", set: "ZZZ", name: "Test Battle" },
    ]),
  );
  writeFileSync(
    join(data, "private-sets.json"),
    JSON.stringify([{ set: "ZZZ", status, feedbackTo }]),
  );
  return dir;
}

const record = (extra: object = {}) => ({
  gameId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  playerName: "Tester",
  seats: {
    P1: { kind: "human" },
    P2: { kind: "bot", settings: { difficulty: 90 } },
  },
  deckNames: { P1: "Custom", P2: "Custom" },
  decks: [
    { id: "P1", monsterDeck: [card("ZZZ-001")], mainDeck: [card("ZZZ-010")] },
    { id: "P2", monsterDeck: [card("ZZZ-001")], mainDeck: [card("ESD01-012")] },
  ],
  botFeedback: [
    {
      kind: "bad",
      at: "2026-12-11T10:00:00Z",
      text: "The bot misplayed its battle card",
      label: "Bot (Hard): Play Test Battle to zone 2 (Turn 4, Main phase)",
      actionIndex: 5,
    },
  ],
  ...extra,
});

/** Discord's API as a mock: each message posted in the set's channel. */
const MESSAGES = `https://discord.com/api/v10/channels/${CHANNEL}/messages`;
function discordApi(ok = true) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, body: JSON.parse(String(init?.body ?? "{}")) });
    if (u === MESSAGES)
      return ok ? Response.json({}) : new Response("no", { status: 403 });
    return new Response("{}", { status: 200 });
  });
  return { fetchImpl, calls };
}

let close: (() => void) | null = null;
afterEach(() => {
  close?.();
  close = null;
});

describe("Paul, Dec 11: feedback from an in-dev custom set goes to its own channel only", () => {
  it("finds the set's channel from the private repo's flag; none for a set that isn't in-dev, a game without its cards, or a placeholder id", async () => {
    const inDev = await readSetFlags(privateRepo("in-dev"));
    expect(inDevRecipient(record(), inDev)).toEqual({
      set: "ZZZ",
      feedbackTo: CHANNEL,
    });
    expect(
      inDevRecipient(
        record({ decks: [{ monsterDeck: [card("ESD01-004")], mainDeck: [] }] }),
        inDev,
      ),
    ).toBeNull();
    // Before the channel exists: a placeholder sends nothing (the reports wait for the backfill).
    expect(
      inDevRecipient(
        record(),
        await readSetFlags(privateRepo("in-dev", "CHANNEL_ID_PENDING")),
      ),
    ).toBeNull();
    const released = await readSetFlags(privateRepo("public"));
    expect(inDevRecipient(record(), released)).toBeNull();
    // No flags file (a private repo from before Dec 11): nobody.
    expect(
      inDevRecipient(
        record(),
        await readSetFlags(mkdtempSync(join(tmpdir(), "none-"))),
      ),
    ).toBeNull();
  });

  it("posts the report (reporter, bot level, decks with lists, turn, note, record id) in the set's channel with the bot token, once per report", async () => {
    const { fetchImpl, calls } = discordApi();
    const recordsDir = mkdtempSync(join(tmpdir(), "private-records-"));
    const feedback = createPrivateFeedback({
      privateSetDir: privateRepo("in-dev"),
      privateRecordsDir: recordsDir,
      botToken: "bot-token",
      fetchImpl: fetchImpl as never,
      log: () => {},
    });
    expect(
      await feedback.onPrivateStored(
        record(),
        "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      ),
    ).toBe(1);
    // Posted in the set's channel by the bot, nowhere else.
    expect(calls.every((c) => c.url === MESSAGES)).toBe(true);
    const text = calls.map((c) => String(c.body["content"])).join("\n");
    for (const part of [
      "Bad Bot!",
      "Tester",
      "Turn 4",
      "human vs Hard",
      "The bot misplayed its battle card",
      "private-records/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.json",
      "--at 5",
      "Decks",
      "1 Card ZZZ-010 ZZZ-010",
    ])
      expect(text).toContain(part);
    expect(calls[0]?.body["allowed_mentions"]).toEqual({ parse: [] });
    // The same upload again: nothing new to send.
    expect(
      await feedback.onPrivateStored(
        record(),
        "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      ),
    ).toBe(0);
    expect(
      JSON.parse(
        readFileSync(join(recordsDir, ".feedback-delivered.json"), "utf8"),
      ),
    ).toHaveLength(1);
  });

  it("a failed post is logged, the record kept, and one line with only the record id goes to #gojisim-dev; the next start sends it (backfill)", async () => {
    const failing = discordApi(false);
    const log = vi.fn();
    const recordsDir = mkdtempSync(join(tmpdir(), "private-records-"));
    writeFileSync(join(recordsDir, "g2.json"), JSON.stringify(record()));
    const options = {
      privateSetDir: privateRepo("in-dev"),
      privateRecordsDir: recordsDir,
      botToken: "bot-token",
      devWebhook: "https://hooks.example/dev",
      log,
    };
    const first = createPrivateFeedback({
      ...options,
      fetchImpl: failing.fetchImpl as never,
    });
    expect(await first.backfill()).toBe(0);
    expect(log).toHaveBeenCalledWith(
      "GojiSim: a private-set feedback post failed (403).",
    );
    const note = failing.calls.find(
      (c) => c.url === "https://hooks.example/dev",
    );
    expect(note?.body).toEqual({
      text: "[GojiSim] A private-set report could not be delivered (record g2).",
    });
    expect(JSON.stringify(note)).not.toContain("Test");
    // The next start: delivered now.
    const working = discordApi();
    const second = createPrivateFeedback({
      ...options,
      fetchImpl: working.fetchImpl as never,
    });
    expect(await second.backfill()).toBe(1);
  });

  it("cuts a long post at line breaks under Discord's 2000 characters", () => {
    const parts = chunks(`${"a".repeat(1500)}\n${"b".repeat(1500)}`);
    expect(parts).toHaveLength(2);
    expect(parts.every((p) => p.length <= 1950)).toBe(true);
  });

  it("an upload of an in-dev game: stored in private-records, posted in the set's channel, nothing to the shared channels", async () => {
    const { fetchImpl, calls } = discordApi();
    const base = mkdtempSync(join(tmpdir(), "server-"));
    const recordsDir = join(base, "records");
    const server = createAppServer({
      distDir: base,
      cardsDir: base,
      recordsDir,
      config: { testSite: true },
      privateSetDir: privateRepo("in-dev"),
      reportsWebhook: "https://hooks.example/reports",
      slackReportsWebhook: "https://hooks.example/slack",
      bugsWebhook: "https://hooks.example/bugs",
      botFeedbackWebhook: "https://hooks.example/bot",
      fetchImpl: fetchImpl as never,
      interactions: { publicKey: "00".repeat(32), botToken: "bot-token" },
    });
    await new Promise<void>((r) => server.listen(0, r));
    close = () => server.close();
    const url = `http://localhost:${(server.address() as AddressInfo).port}`;
    const res = await fetch(`${url}/api/games`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(record({ version: 1, actions: [], seed: 1 })),
    });
    expect(res.status).toBe(201);
    await vi.waitFor(() =>
      expect(calls.some((c) => c.url === MESSAGES)).toBe(true),
    );
    expect(calls.some((c) => c.url.startsWith("https://hooks.example"))).toBe(
      false,
    );
    expect(
      JSON.parse(
        readFileSync(
          join(
            base,
            "private-records",
            "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.json",
          ),
          "utf8",
        ),
      )["gameId"],
    ).toBe("aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
  });
});
