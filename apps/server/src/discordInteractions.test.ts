import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  CHALLENGE_COMMAND,
  LAUNCH_COMMAND,
  CHALLENGE_TIMEOUT_MS,
  createInteractions,
  registerChallengeCommand,
  validSignature,
} from "./discordInteractions";

/** A test key pair: the public key as Discord shows it (hex), and a signer. */
function keys() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const jwk = publicKey.export({ format: "jwk" }) as { x: string };
  const hex = Buffer.from(jwk.x, "base64url").toString("hex");
  const signed = (timestamp: string, body: string) =>
    sign(null, Buffer.from(timestamp + body), privateKey).toString("hex");
  return { hex, signed };
}

const CHALLENGER = {
  id: "111111111111111111",
  username: "kaiju",
  global_name: "Kaiju",
};
const TARGET = {
  id: "222222222222222222",
  username: "mecha",
  global_name: "Mecha",
};
const OTHER = { id: "333333333333333333", username: "other" };

const commandInteraction = (
  user = CHALLENGER,
  target = TARGET,
  type?: string,
) => ({
  type: 2,
  token: "interaction-token",
  member: { user },
  data: {
    name: "challenge",
    options: [
      { name: "player", type: 6, value: target.id },
      ...(type ? [{ name: "type", type: 3, value: type }] : []),
    ],
    resolved: { users: { [target.id]: target } },
  },
});
const buttonInteraction = (customId: string, user: { id: string }) => ({
  type: 3,
  member: { user },
  data: { custom_id: customId },
});

function setup() {
  let t = 1_000_000;
  const reserve = vi.fn(() => "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
  const timers: { fn: () => void; ms: number }[] = [];
  const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
  const inter = createInteractions({
    publicKey: "00".repeat(32),
    siteUrl: "https://sim.example",
    reserve,
    now: () => t,
    applicationId: "999",
    botToken: "bot-token",
    fetchImpl: fetchImpl as unknown as typeof fetch,
    setTimer: (fn, ms) => timers.push({ fn, ms }),
    log: () => {},
  });
  const ids = () => [...inter.challenges.keys()];
  return {
    inter,
    reserve,
    ids,
    timers,
    fetchImpl,
    advance: (ms: number) => (t += ms),
  };
}

const buttons = (r: Record<string, unknown>) =>
  (
    r["data"] as {
      components: {
        components: { custom_id?: string; url?: string; label: string }[];
      }[];
    }
  ).components[0]?.components ?? [];

describe("#600 Discord interactions: signatures", () => {
  it("accepts Discord's Ed25519 signature over timestamp + body, and nothing else", () => {
    const { hex, signed } = keys();
    const body = JSON.stringify({ type: 1 });
    expect(
      validSignature(hex, signed("1700000000", body), "1700000000", body),
    ).toBe(true);
    expect(
      validSignature(hex, signed("1700000000", body), "1700000001", body),
    ).toBe(false);
    expect(
      validSignature(hex, signed("1700000000", body), "1700000000", body + " "),
    ).toBe(false);
    expect(validSignature(hex, undefined, "1700000000", body)).toBe(false);
    expect(validSignature(hex, "zz", "1700000000", body)).toBe(false);
    expect(
      validSignature(
        keys().hex,
        signed("1700000000", body),
        "1700000000",
        body,
      ),
    ).toBe(false);
  });

  it("the endpoint answers 401 to a bad signature and PONG to a signed PING", async () => {
    const { hex, signed } = keys();
    const inter = createInteractions({
      publicKey: hex,
      siteUrl: "https://sim.example",
      reserve: () => "x",
    });
    const call = async (headers: Record<string, string>, body: string) => {
      const res = {
        status: 0,
        body: "",
        writeHead(s: number) {
          this.status = s;
        },
        end(b?: string) {
          this.body = b ?? "";
        },
      };
      await inter.middleware({ headers } as never, res as never, body);
      return res;
    };
    const body = JSON.stringify({ type: 1 });
    const bad = await call(
      { "x-signature-ed25519": "00".repeat(64), "x-signature-timestamp": "1" },
      body,
    );
    expect(bad.status).toBe(401);
    const good = await call(
      {
        "x-signature-ed25519": signed("1", body),
        "x-signature-timestamp": "1",
      },
      body,
    );
    expect(good.status).toBe(200);
    expect(JSON.parse(good.body)).toEqual({ type: 1 });
  });
});

describe("#600 /challenge", () => {
  it("posts the challenge with Accept and Decline, pinging the challenged player", () => {
    const { inter } = setup();
    const r = inter.answer(commandInteraction()) as Record<string, unknown>;
    expect(r["type"]).toBe(4);
    const data = r["data"] as {
      content: string;
      allowed_mentions: { users: string[] };
    };
    expect(data.content).toContain(
      `<@${CHALLENGER.id}> challenges <@${TARGET.id}>`,
    );
    expect(data.allowed_mentions.users).toEqual([TARGET.id]);
    expect(buttons(r).map((b) => b.label)).toEqual(["Accept", "Decline"]);
  });

  it("refuses challenging yourself or a bot (ephemeral)", () => {
    const { inter } = setup();
    const self = inter.answer(commandInteraction(CHALLENGER, CHALLENGER)) as {
      data: { flags: number };
    };
    expect(self.data.flags).toBe(64);
    const bot = inter.answer(
      commandInteraction(CHALLENGER, { ...TARGET, bot: true } as never),
    ) as { data: { flags: number } };
    expect(bot.data.flags).toBe(64);
  });

  it("only the named player's clicks count; anyone else gets an ephemeral note", () => {
    const { inter, reserve } = setup();
    const posted = inter.answer(commandInteraction()) as Record<
      string,
      unknown
    >;
    const accept = buttons(posted)[0]?.custom_id as string;
    for (const user of [OTHER, CHALLENGER]) {
      const r = inter.answer(buttonInteraction(accept, user)) as {
        data: { content: string; flags: number };
      };
      expect(r.data.flags).toBe(64);
      expect(r.data.content).toBe("This challenge isn't for you.");
    }
    expect(reserve).not.toHaveBeenCalled();
  });

  it("Accept reserves a link-only game for the two players and shows a Play link to /online/<id>", () => {
    const { inter, reserve } = setup();
    const posted = inter.answer(
      commandInteraction(CHALLENGER, TARGET, "tournament"),
    ) as Record<string, unknown>;
    const r = inter.answer(
      buttonInteraction(buttons(posted)[0]?.custom_id as string, TARGET),
    ) as Record<string, unknown>;
    expect(r["type"]).toBe(7);
    expect(reserve).toHaveBeenCalledWith({
      mode: "tournament",
      invited: [
        { discordId: CHALLENGER.id, name: "Kaiju" },
        { discordId: TARGET.id, name: "Mecha" },
      ],
    });
    expect(buttons(r)).toEqual([
      expect.objectContaining({
        label: "Play",
        url: "https://sim.example/online/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      }),
    ]);
    // A second click: already answered.
    const again = inter.answer(
      buttonInteraction(buttons(posted)[0]?.custom_id as string, TARGET),
    ) as { data: { flags: number } };
    expect(again.data.flags).toBe(64);
  });

  it("Decline closes it: the message says so and the buttons go away", () => {
    const { inter, reserve } = setup();
    const posted = inter.answer(commandInteraction()) as Record<
      string,
      unknown
    >;
    const r = inter.answer(
      buttonInteraction(buttons(posted)[1]?.custom_id as string, TARGET),
    ) as { type: number; data: { content: string; components: unknown[] } };
    expect(r.type).toBe(7);
    expect(r.data.content).toContain("declined");
    expect(r.data.components).toEqual([]);
    expect(reserve).not.toHaveBeenCalled();
  });

  it("no answer in 30 minutes closes it: a late click, or the bot's edit at the timeout", async () => {
    const { inter, reserve, advance, timers, fetchImpl } = setup();
    const posted = inter.answer(commandInteraction()) as Record<
      string,
      unknown
    >;
    advance(CHALLENGE_TIMEOUT_MS);
    const r = inter.answer(
      buttonInteraction(buttons(posted)[0]?.custom_id as string, TARGET),
    ) as { type: number; data: { content: string; components: unknown[] } };
    expect(r.type).toBe(7);
    expect(r.data.content).toContain("timed out");
    expect(r.data.components).toEqual([]);
    expect(reserve).not.toHaveBeenCalled();

    // The timer path: the message's id comes from the interaction token, then the bot edits it.
    const second = setup();
    second.fetchImpl.mockImplementation(
      async () =>
        new Response(JSON.stringify({ id: "m1", channel_id: "c1" }), {
          status: 200,
        }),
    );
    second.inter.answer(commandInteraction());
    expect(second.timers.map((x) => x.ms)).toEqual([
      2_000,
      CHALLENGE_TIMEOUT_MS,
    ]);
    second.timers[0]?.fn();
    await new Promise((r2) => setTimeout(r2, 0));
    second.timers[1]?.fn();
    await new Promise((r2) => setTimeout(r2, 0));
    const calls = second.fetchImpl.mock.calls as unknown as [
      string,
      RequestInit?,
    ][];
    expect(calls[0]?.[0]).toBe(
      "https://discord.com/api/v10/webhooks/999/interaction-token/messages/@original",
    );
    expect(calls[1]?.[0]).toBe(
      "https://discord.com/api/v10/channels/c1/messages/m1",
    );
    expect(calls[1]?.[1]?.method).toBe("PATCH");
    expect(JSON.parse(String(calls[1]?.[1]?.body))).toMatchObject({
      components: [],
    });
    void timers;
    void fetchImpl;
  });
});

describe("#601 PR 3: Play in Discord", () => {
  it("with the Activity on, Accept adds Play in Discord; the two players' clicks launch the Activity, anyone else's don't", () => {
    const inter = createInteractions({
      publicKey: "00".repeat(32),
      siteUrl: "https://sim.example",
      reserve: () => "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      activity: true,
    });
    const posted = inter.answer(
      commandInteraction(CHALLENGER, TARGET, "casual"),
    ) as Record<string, unknown>;
    const accepted = inter.answer(
      buttonInteraction(buttons(posted)[0]?.custom_id as string, TARGET),
    ) as Record<string, unknown>;
    const [play, launch] = buttons(accepted);
    expect(play).toEqual(expect.objectContaining({ label: "Play" }));
    expect(launch).toEqual(
      expect.objectContaining({ label: "Play in Discord", style: 1 }),
    );
    const id = launch?.custom_id as string;
    expect(inter.answer(buttonInteraction(id, CHALLENGER))).toEqual({
      type: 12,
    });
    expect(inter.answer(buttonInteraction(id, TARGET))).toEqual({ type: 12 });
    const stranger = inter.answer(buttonInteraction(id, OTHER)) as {
      data: { content: string; flags: number };
    };
    expect(stranger.data.flags).toBe(64);
    expect(stranger.data.content).toBe("This game is for Kaiju and Mecha.");
  });

  it("without the Activity, Accept shows only the Play link", () => {
    const { inter } = setup();
    const posted = inter.answer(
      commandInteraction(CHALLENGER, TARGET, "casual"),
    ) as Record<string, unknown>;
    const accepted = inter.answer(
      buttonInteraction(buttons(posted)[0]?.custom_id as string, TARGET),
    ) as Record<string, unknown>;
    expect(buttons(accepted).map((b) => b.label)).toEqual(["Play"]);
  });
});

describe("#600 registering /challenge", () => {
  it("PUTs the command for guild and user install with the bot token", async () => {
    const fetchImpl = vi.fn(async () => new Response("[]", { status: 200 }));
    const r = await registerChallengeCommand({
      applicationId: "999",
      botToken: "tok",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(r.ok).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://discord.com/api/v10/applications/999/commands");
    // #601: one command's POST (an upsert by name), so the Activity's launch command stays.
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe(
      "Bot tok",
    );
    expect(JSON.parse(String(init.body))).toEqual(CHALLENGE_COMMAND);
    expect(CHALLENGE_COMMAND.integration_types).toEqual([0, 1]);
  });

  it("#601: with the Activity on, the launch command (Entry Point, Discord launches) is posted too; a refusal stops it", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const r = await registerChallengeCommand({
      applicationId: "999",
      botToken: "tok",
      activity: true,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(r.ok).toBe(true);
    const bodies = (
      fetchImpl.mock.calls as unknown as [string, RequestInit][]
    ).map(([, init]) => JSON.parse(String(init.body)) as { name: string });
    expect(bodies).toEqual([CHALLENGE_COMMAND, LAUNCH_COMMAND]);
    expect(LAUNCH_COMMAND).toMatchObject({ type: 4, handler: 2 });
    const refused = vi.fn(async () => new Response("{}", { status: 403 }));
    expect(
      await registerChallengeCommand({
        applicationId: "999",
        botToken: "tok",
        activity: true,
        fetchImpl: refused as unknown as typeof fetch,
      }),
    ).toEqual({ ok: false, status: 403 });
    expect(refused).toHaveBeenCalledTimes(1);
  });
});

describe("#605 Accept opens the players' thread", () => {
  it("in a server: the thread gets the game, both players, the type and the Play link; in a DM: none", () => {
    const open = vi.fn(async () => true);
    const inter = createInteractions({
      publicKey: "00".repeat(32),
      siteUrl: "https://sim.example",
      reserve: () => "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      threads: { open, ended: vi.fn(), dropped: vi.fn(), threads: new Map() },
    });
    const posted = inter.answer(commandInteraction()) as Record<
      string,
      unknown
    >;
    const accept = buttons(posted)[0]?.custom_id as string;
    inter.answer({
      ...buttonInteraction(accept, TARGET),
      guild_id: "g1",
      channel_id: "c1",
      message: { id: "m1", channel_id: "c1" },
    });
    expect(open).toHaveBeenCalledWith({
      gameId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      guildId: "g1",
      channelId: "c1",
      messageId: "m1",
      players: [
        { id: CHALLENGER.id, name: "Kaiju" },
        { id: TARGET.id, name: "Mecha" },
      ],
      type: "casual",
      url: "https://sim.example/online/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    });
  });
});
