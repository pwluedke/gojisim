import { createPublicKey, randomUUID, verify } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ChallengeThreads } from "./discordThreads.js";

/**
 * #600 (Paul, Dec 8): `/challenge @player` in Discord. Discord's HTTP interactions endpoint
 * (`POST /api/discord/interactions`), no gateway connection:
 *
 * - Every request's Ed25519 signature is checked against the app's public key
 *   (`DISCORD_PUBLIC_KEY`); a bad one gets 401. Without the key and the bot token
 *   (`DISCORD_BOT_TOKEN`) the route answers 404 and nothing else changes.
 * - `/challenge player:@someone [type]` posts "@challenger challenges @someone" with Accept and
 *   Decline. Only the named player's clicks count; anyone else gets an ephemeral "This
 *   challenge isn't for you."
 * - Accept reserves a link-only online game for the two of them (`reserve`, the head to head
 *   server) and the message shows a Play link to `/online/<id>`. Decline, or no answer in 30
 *   minutes, closes it and the buttons go away.
 *
 * Challenges live in memory: a restart drops the open ones (their buttons then say so).
 */

/** No answer in this long closes the challenge (Paul: 30 minutes). */
export const CHALLENGE_TIMEOUT_MS = 30 * 60_000;

/** Discord's interaction and response types (only the ones used here). */
const PING = 1;
const APPLICATION_COMMAND = 2;
const MESSAGE_COMPONENT = 3;
const PONG = 1;
const CHANNEL_MESSAGE = 4;
const UPDATE_MESSAGE = 7;
const EPHEMERAL = 64;
const ACTION_ROW = 1;
const BUTTON = 2;
const STYLE_SUCCESS = 3;
const STYLE_DANGER = 4;
const STYLE_LINK = 5;
const STYLE_PRIMARY = 1;
/** #601: the interaction answer that opens the app's Activity for the person who clicked. */
const LAUNCH_ACTIVITY = 12;

export type MatchType = "casual" | "tournament";

export interface Challenge {
  id: string;
  challenger: { id: string; name: string };
  challenged: { id: string; name: string };
  type: MatchType;
  createdAt: number;
  state: "open" | "accepted" | "declined" | "expired";
  gameId: string | null;
  /** The posted message, once known (for closing it at the timeout with the bot token). */
  message?: { channelId: string; messageId: string };
}

export interface InteractionsOptions {
  /** `DISCORD_PUBLIC_KEY`: the app's public key, hex (Developer Portal, General Information). */
  publicKey: string;
  /** The site's address for the Play link (`https://<host>`). */
  siteUrl: string;
  /** Reserves a link-only online game for two Discord accounts; answers its id. */
  reserve: (r: {
    mode: MatchType;
    invited: { discordId: string; name: string }[];
  }) => string;
  now?: () => number;
  /**
   * For closing a challenge at the timeout without a click: the app id and bot token (the
   * interaction's own token lasts only 15 minutes). Without them a late click closes it.
   */
  applicationId?: string;
  botToken?: string;
  fetchImpl?: typeof fetch;
  /** Tests run the timers by hand. */
  setTimer?: (fn: () => void, ms: number) => void;
  /** #605: a thread per accepted challenge (in a server; none in DMs). */
  threads?: ChallengeThreads;
  /**
   * #601 PR 3 (`GOJISIM_ACTIVITY`): Accept adds "Play in Discord", which opens the game as the
   * app's Activity for each of the two players (Discord launches it for whoever clicks).
   */
  activity?: boolean;
  log?: (line: string) => void;
}

/** Discord's signature check: Ed25519 over the timestamp and the raw body. */
export function validSignature(
  publicKeyHex: string,
  signatureHex: string | undefined,
  timestamp: string | undefined,
  body: string,
): boolean {
  if (!signatureHex || !timestamp) return false;
  if (!/^[0-9a-f]{64}$/i.test(publicKeyHex)) return false;
  if (!/^[0-9a-f]{128}$/i.test(signatureHex)) return false;
  try {
    const key = createPublicKey({
      key: {
        kty: "OKP",
        crv: "Ed25519",
        x: Buffer.from(publicKeyHex, "hex").toString("base64url"),
      },
      format: "jwk",
    });
    return verify(
      null,
      Buffer.from(timestamp + body),
      key,
      Buffer.from(signatureHex, "hex"),
    );
  } catch {
    return false;
  }
}

type Json = Record<string, unknown>;
const mention = (id: string) => `<@${id}>`;
const userOf = (interaction: Json): { id: string; name: string } | null => {
  const member = interaction["member"] as Json | undefined;
  const user = (member?.["user"] ?? interaction["user"]) as Json | undefined;
  const id = user?.["id"];
  if (typeof id !== "string") return null;
  const name =
    (member?.["nick"] as string | undefined) ??
    (user?.["global_name"] as string | undefined) ??
    (user?.["username"] as string | undefined) ??
    "A player";
  return { id, name };
};

/** The interaction handler: the challenges and the answer to one interaction. */
export function createInteractions(options: InteractionsOptions) {
  const now = options.now ?? (() => Date.now());
  const fetchImpl = options.fetchImpl ?? fetch;
  const setTimer =
    options.setTimer ??
    ((fn: () => void, ms: number) => {
      setTimeout(fn, ms).unref();
    });
  const log = options.log ?? ((line: string) => console.log(line));
  const challenges = new Map<string, Challenge>();
  const API = "https://discord.com/api/v10";

  /**
   * After posting: learn the message's channel and id with the interaction token (good for 15
   * minutes), then at the timeout close it with the bot token if it's still open. Best effort:
   * where the bot can't see the channel (a user-install DM), a late click closes it instead.
   */
  const watch = (c: Challenge, interactionToken: string) => {
    const { applicationId, botToken } = options;
    if (!applicationId || !botToken) return;
    setTimer(() => {
      fetchImpl(
        `${API}/webhooks/${applicationId}/${interactionToken}/messages/@original`,
      )
        .then(async (res) => {
          if (!res.ok) return;
          const m = (await res.json()) as Json;
          if (
            typeof m["id"] === "string" &&
            typeof m["channel_id"] === "string"
          )
            c.message = { channelId: m["channel_id"], messageId: m["id"] };
        })
        .catch(() => {});
    }, 2_000);
    setTimer(() => {
      if (c.state !== "open" || !c.message) return;
      c.state = "expired";
      fetchImpl(
        `${API}/channels/${c.message.channelId}/messages/${c.message.messageId}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bot ${botToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(closed(c, timedOut(c)).data),
        },
      )
        .then((res) => {
          if (!res.ok)
            log(`GojiSim: closing a timed-out challenge failed: ${res.status}`);
        })
        .catch(() => {});
    }, CHALLENGE_TIMEOUT_MS);
  };
  const timedOut = (c: Challenge) =>
    `${mention(c.challenger.id)}'s challenge to ${mention(c.challenged.id)} timed out (no answer in 30 minutes).`;

  const closed = (_c: Challenge, text: string) => ({
    type: UPDATE_MESSAGE,
    data: { content: text, components: [], allowed_mentions: { parse: [] } },
  });
  const expireIfDue = (c: Challenge) => {
    if (c.state === "open" && now() - c.createdAt >= CHALLENGE_TIMEOUT_MS)
      c.state = "expired";
  };
  const sweep = () => {
    for (const [id, c] of challenges)
      if (now() - c.createdAt >= CHALLENGE_TIMEOUT_MS * 2)
        challenges.delete(id);
  };

  const command = (interaction: Json): Json => {
    const data = interaction["data"] as Json | undefined;
    if (data?.["name"] !== "challenge")
      return ephemeral("I don't know that command.");
    const challenger = userOf(interaction);
    const opts = (data["options"] as Json[] | undefined) ?? [];
    const playerId = opts.find((o) => o["name"] === "player")?.["value"];
    const typeOpt = opts.find((o) => o["name"] === "type")?.["value"];
    if (!challenger || typeof playerId !== "string")
      return ephemeral("Pick a player to challenge.");
    if (playerId === challenger.id)
      return ephemeral("You can't challenge yourself.");
    const resolved = (data["resolved"] as Json | undefined)?.["users"] as
      Record<string, Json> | undefined;
    const target = resolved?.[playerId];
    if (target?.["bot"] === true)
      return ephemeral("Bots can't take a challenge.");
    const challengedName =
      (target?.["global_name"] as string | undefined) ??
      (target?.["username"] as string | undefined) ??
      "a player";
    sweep();
    const c: Challenge = {
      id: randomUUID(),
      challenger,
      challenged: { id: playerId, name: challengedName },
      type: typeOpt === "tournament" ? "tournament" : "casual",
      createdAt: now(),
      state: "open",
      gameId: null,
    };
    challenges.set(c.id, c);
    const token = interaction["token"];
    if (typeof token === "string") watch(c, token);
    return {
      type: CHANNEL_MESSAGE,
      data: {
        content: `${mention(c.challenger.id)} challenges ${mention(c.challenged.id)} to a ${c.type} game of GojiSim.`,
        allowed_mentions: { users: [c.challenged.id] },
        components: [
          {
            type: ACTION_ROW,
            components: [
              {
                type: BUTTON,
                style: STYLE_SUCCESS,
                label: "Accept",
                custom_id: `challenge:accept:${c.id}`,
              },
              {
                type: BUTTON,
                style: STYLE_DANGER,
                label: "Decline",
                custom_id: `challenge:decline:${c.id}`,
              },
            ],
          },
        ],
      },
    };
  };

  const button = (interaction: Json): Json => {
    const customId = (interaction["data"] as Json | undefined)?.["custom_id"];
    const m =
      typeof customId === "string"
        ? /^challenge:(accept|decline|launch):([0-9a-f-]{36})$/.exec(customId)
        : null;
    if (!m) return ephemeral("That button doesn't work any more.");
    // #601 PR 3: "Play in Discord": only the two players; Discord opens the Activity, which finds
    // their game (`gameFor`) and seats them by their Discord account.
    if (m[1] === "launch") {
      const c = challenges.get(m[2] as string);
      const user = userOf(interaction);
      if (!c || !c.gameId) return ephemeral("This game is no longer open.");
      if (!user || (user.id !== c.challenger.id && user.id !== c.challenged.id))
        return ephemeral(
          `This game is for ${c.challenger.name} and ${c.challenged.name}.`,
        );
      return { type: LAUNCH_ACTIVITY };
    }
    const c = challenges.get(m[2] as string);
    if (!c)
      return closedMessage(
        "This challenge is no longer open (the server restarted or it timed out).",
      );
    const user = userOf(interaction);
    if (!user || user.id !== c.challenged.id)
      return ephemeral("This challenge isn't for you.");
    expireIfDue(c);
    if (c.state === "expired") return closed(c, timedOut(c));
    if (c.state !== "open")
      return ephemeral("You already answered this challenge.");
    if (m[1] === "decline") {
      c.state = "declined";
      return closed(
        c,
        `${mention(c.challenged.id)} declined ${mention(c.challenger.id)}'s challenge.`,
      );
    }
    c.gameId = options.reserve({
      mode: c.type,
      invited: [
        { discordId: c.challenger.id, name: c.challenger.name },
        { discordId: c.challenged.id, name: c.challenged.name },
      ],
    });
    c.state = "accepted";
    const url = `${options.siteUrl}/online/${c.gameId}`;
    // #605: the players' thread, after this answer (Discord wants it within 3 seconds).
    const message = interaction["message"] as Json | undefined;
    const channelId = interaction["channel_id"] ?? message?.["channel_id"];
    if (
      options.threads &&
      typeof channelId === "string" &&
      typeof message?.["id"] === "string"
    )
      void options.threads.open({
        gameId: c.gameId,
        guildId:
          typeof interaction["guild_id"] === "string"
            ? interaction["guild_id"]
            : null,
        channelId,
        messageId: message["id"],
        players: [c.challenger, c.challenged],
        type: c.type,
        url,
      });
    return {
      type: UPDATE_MESSAGE,
      data: {
        content: `${mention(c.challenged.id)} accepted ${mention(c.challenger.id)}'s challenge (${c.type}). Both of you: open the game with Play, sign in with Discord and pick a deck.`,
        allowed_mentions: { users: [c.challenger.id] },
        components: [
          {
            type: ACTION_ROW,
            components: [
              { type: BUTTON, style: STYLE_LINK, label: "Play", url },
              ...(options.activity
                ? [
                    {
                      type: BUTTON,
                      style: STYLE_PRIMARY,
                      label: "Play in Discord",
                      custom_id: `challenge:launch:${c.id}`,
                    },
                  ]
                : []),
            ],
          },
        ],
      },
    };
  };

  /** One verified interaction's answer. */
  const answer = (interaction: Json): Json => {
    switch (interaction["type"]) {
      case PING:
        return { type: PONG };
      case APPLICATION_COMMAND:
        return command(interaction);
      case MESSAGE_COMPONENT:
        return button(interaction);
      default:
        return ephemeral("I can't answer that.");
    }
  };

  /** `POST /api/discord/interactions`: the signature checked, then the answer. */
  const middleware = async (
    req: IncomingMessage,
    res: ServerResponse,
    body: string,
  ) => {
    const sig = req.headers["x-signature-ed25519"];
    const ts = req.headers["x-signature-timestamp"];
    if (
      !validSignature(
        options.publicKey,
        typeof sig === "string" ? sig : undefined,
        typeof ts === "string" ? ts : undefined,
        body,
      )
    ) {
      res.writeHead(401, { "Content-Type": "text/plain" });
      res.end("invalid request signature");
      return;
    }
    let interaction: Json;
    try {
      interaction = JSON.parse(body) as Json;
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end("bad json");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(answer(interaction)));
  };

  return { answer, middleware, challenges };
}

function ephemeral(content: string): Json {
  return { type: CHANNEL_MESSAGE, data: { content, flags: EPHEMERAL } };
}

function closedMessage(content: string): Json {
  return {
    type: UPDATE_MESSAGE,
    data: { content, components: [], allowed_mentions: { parse: [] } },
  };
}

/**
 * The `/challenge` command's definition, for `registerChallengeCommand` (and the setup docs):
 * guild install and user install, in servers, the bot's DMs and other DMs.
 */
export const CHALLENGE_COMMAND = {
  name: "challenge",
  type: 1,
  description: "Challenge a player to an online game of GojiSim",
  integration_types: [0, 1],
  contexts: [0, 1, 2],
  options: [
    {
      type: 6,
      name: "player",
      description: "Who to challenge",
      required: true,
    },
    {
      type: 3,
      name: "type",
      description: "Casual (the default) or tournament",
      required: false,
      choices: [
        { name: "Casual", value: "casual" },
        { name: "Tournament", value: "tournament" },
      ],
    },
  ],
} as const;

/**
 * #601: the Activity's Entry Point command (type 4, PRIMARY_ENTRY_POINT; handler 2,
 * DISCORD_LAUNCH_ACTIVITY: Discord opens the Activity itself). Discord didn't make it when
 * Activities were turned on (Dec 10), and without it "Choose Activity" can't launch the app.
 */
export const LAUNCH_COMMAND = {
  name: "launch",
  description: "Open GojiSim",
  type: 4,
  handler: 2,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
} as const;

/**
 * Registers (or updates) `/challenge` for the app, and with `activity` the Activity's launch
 * command too: one `POST` per command with the bot token, which makes it or replaces the one of
 * that name and leaves the app's other commands alone. A failure gives the first failed status.
 */
export async function registerChallengeCommand({
  applicationId,
  botToken,
  activity = false,
  fetchImpl = fetch,
}: {
  applicationId: string;
  botToken: string;
  activity?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; status: number }> {
  let last = { ok: true, status: 200 };
  for (const command of activity
    ? [CHALLENGE_COMMAND, LAUNCH_COMMAND]
    : [CHALLENGE_COMMAND]) {
    const res = await fetchImpl(
      `https://discord.com/api/v10/applications/${applicationId}/commands`,
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${botToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(command),
      },
    );
    if (!res.ok) return { ok: false, status: res.status };
    last = { ok: true, status: res.status };
  }
  return last;
}
