/**
 * Voice tables (Paul, Dec 20): a temporary voice channel per accepted `/challenge`, named after
 * the match ("Table: Paul vs Ian"), under one "Game tables" category. Discord REST with the
 * ChallengeBot token, no gateway connection:
 *
 * - On Accept (in a server): the voice channel, then an invite that opens the game as the app's
 *   Activity in it (an embedded-application invite). Without the app id, or when Discord refuses
 *   that invite, the link is the plain channel link. The challenge thread gets the link.
 * - When the game ends (win, claim, abandon) or nobody opens it: the channel is deleted.
 * - A sweep every few minutes deletes tables older than `MAX_AGE_MS`, found by listing the
 *   category, so a restart (which forgets the in-memory list) doesn't leave them behind. Without
 *   a gateway connection the bot can't see who is in a voice channel, so "empty for 15 minutes"
 *   isn't checked; the 3-hour limit and the end-of-game delete cover it.
 * - Missing permissions (Manage Channels, Create Invite) are logged once per server at the first
 *   table, and a refusal leaves the challenge as it was (thread and Play link). Never a token,
 *   never a message's text, in the log.
 */

const API = "https://discord.com/api/v10";
const GUILD_VOICE = 2;
const GUILD_CATEGORY = 4;
/** Discord's invite target type for an embedded application (an Activity). */
const EMBEDDED_APPLICATION = 2;
export const TABLE_PREFIX = "Table: ";
export const CATEGORY_NAME = "Game tables";
/** A table older than this is deleted by the sweep (Paul: 3 hours). */
export const MAX_AGE_MS = 3 * 60 * 60_000;
/** How often the sweep runs. */
export const SWEEP_MS = 5 * 60_000;

/** Discord permission bits the tables use. */
export const PERMISSIONS = {
  createInvite: 1n << 0n,
  administrator: 1n << 3n,
  manageChannels: 1n << 4n,
} as const;

/** Discord snowflake ids carry their creation time (ms since 2015-01-01). */
export function snowflakeTime(id: string): number {
  return Number(BigInt(id) >> 22n) + 1_420_070_400_000;
}

export interface VoiceTables {
  /** Makes the table; answers the link to post, or `null` when there's none (logged). */
  open: (t: {
    gameId: string;
    guildId: string;
    players: { name: string }[];
  }) => Promise<string | null>;
  /** The game is over (or never opened): the table goes. */
  close: (gameId: string) => Promise<void>;
  /** Deletes tables older than `MAX_AGE_MS` in every server a table was made in. */
  sweep: () => Promise<void>;
  /** Open tables by game id (tests). */
  tables: Map<string, { guildId: string; channelId: string }>;
}

export function createVoiceTables({
  botToken,
  applicationId,
  fetchImpl = fetch,
  log = (line: string) => console.log(line),
  now = () => Date.now(),
}: {
  botToken: string;
  applicationId?: string;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
  now?: () => number;
}): VoiceTables {
  const tables = new Map<string, { guildId: string; channelId: string }>();
  const categories = new Map<string, string>();
  const checked = new Set<string>();
  const call = (path: string, method: string, body?: unknown) =>
    fetchImpl(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bot ${botToken}`,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  /** Logs the permissions the tables need that the bot's roles don't give (once per server). */
  const checkPermissions = async (guildId: string) => {
    if (checked.has(guildId)) return;
    checked.add(guildId);
    try {
      const me = (await (await call("/users/@me", "GET")).json()) as {
        id?: string;
      };
      if (!me.id) return;
      const member = (await (
        await call(`/guilds/${guildId}/members/${me.id}`, "GET")
      ).json()) as { roles?: string[] };
      const roles = (await (
        await call(`/guilds/${guildId}/roles`, "GET")
      ).json()) as { id: string; permissions: string }[];
      const mine = new Set([...(member.roles ?? []), guildId]);
      let bits = 0n;
      for (const r of roles) if (mine.has(r.id)) bits |= BigInt(r.permissions);
      if (bits & PERMISSIONS.administrator) return;
      const missing = [
        ...(bits & PERMISSIONS.manageChannels ? [] : ["Manage Channels"]),
        ...(bits & PERMISSIONS.createInvite ? [] : ["Create Invite"]),
      ];
      if (missing.length > 0)
        log(
          `GojiSim: voice tables need ${missing.join(" and ")} for ChallengeBot's role`,
        );
    } catch (error) {
      log(
        `GojiSim: voice table permission check failed: ${String(error).slice(0, 120)}`,
      );
    }
  };

  /** The "Game tables" category: found by name, else made once. */
  const category = async (guildId: string): Promise<string | null> => {
    const known = categories.get(guildId);
    if (known) return known;
    const list = await call(`/guilds/${guildId}/channels`, "GET");
    if (list.ok) {
      const channels = (await list.json()) as {
        id: string;
        type: number;
        name: string;
      }[];
      const found = channels.find(
        (c) => c.type === GUILD_CATEGORY && c.name === CATEGORY_NAME,
      );
      if (found) {
        categories.set(guildId, found.id);
        return found.id;
      }
    }
    const made = await call(`/guilds/${guildId}/channels`, "POST", {
      name: CATEGORY_NAME,
      type: GUILD_CATEGORY,
    });
    if (!made.ok) {
      log(`GojiSim: no voice table category (${made.status})`);
      return null;
    }
    const c = (await made.json()) as { id?: string };
    if (typeof c.id !== "string") return null;
    categories.set(guildId, c.id);
    return c.id;
  };

  const open: VoiceTables["open"] = async (t) => {
    try {
      await checkPermissions(t.guildId);
      const parent = await category(t.guildId);
      if (!parent) return null;
      const name =
        `${TABLE_PREFIX}${t.players.map((p) => p.name).join(" vs ")}`.slice(
          0,
          100,
        );
      const res = await call(`/guilds/${t.guildId}/channels`, "POST", {
        name,
        type: GUILD_VOICE,
        parent_id: parent,
      });
      if (!res.ok) {
        log(
          `GojiSim: no voice table (${res.status}); the thread and Play link stand`,
        );
        return null;
      }
      const channel = (await res.json()) as { id?: string };
      if (typeof channel.id !== "string") return null;
      tables.set(t.gameId, { guildId: t.guildId, channelId: channel.id });
      const plain = `https://discord.com/channels/${t.guildId}/${channel.id}`;
      if (!applicationId) return plain;
      const invite = await call(`/channels/${channel.id}/invites`, "POST", {
        max_age: Math.round(MAX_AGE_MS / 1000),
        target_type: EMBEDDED_APPLICATION,
        target_application_id: applicationId,
      });
      if (!invite.ok) {
        log(
          `GojiSim: voice table Activity invite refused (${invite.status}); using the channel link`,
        );
        return plain;
      }
      const code = ((await invite.json()) as { code?: string }).code;
      return typeof code === "string" ? `https://discord.gg/${code}` : plain;
    } catch (error) {
      log(`GojiSim: voice table failed: ${String(error).slice(0, 120)}`);
      return null;
    }
  };

  const remove = async (channelId: string) => {
    const res = await call(`/channels/${channelId}`, "DELETE");
    if (!res.ok && res.status !== 404)
      log(`GojiSim: deleting a voice table failed (${res.status})`);
  };

  const close: VoiceTables["close"] = async (gameId) => {
    const table = tables.get(gameId);
    if (!table) return;
    tables.delete(gameId);
    try {
      await remove(table.channelId);
    } catch (error) {
      log(
        `GojiSim: deleting a voice table failed: ${String(error).slice(0, 120)}`,
      );
    }
  };

  const sweep: VoiceTables["sweep"] = async () => {
    for (const [guildId, parent] of categories) {
      try {
        const list = await call(`/guilds/${guildId}/channels`, "GET");
        if (!list.ok) continue;
        const channels = (await list.json()) as {
          id: string;
          type: number;
          name: string;
          parent_id?: string | null;
        }[];
        for (const c of channels)
          if (
            c.type === GUILD_VOICE &&
            c.parent_id === parent &&
            c.name.startsWith(TABLE_PREFIX) &&
            now() - snowflakeTime(c.id) > MAX_AGE_MS
          ) {
            await remove(c.id);
            for (const [gameId, t] of tables)
              if (t.channelId === c.id) tables.delete(gameId);
          }
      } catch (error) {
        log(
          `GojiSim: voice table sweep failed: ${String(error).slice(0, 120)}`,
        );
      }
    }
  };

  return { open, close, sweep, tables };
}
