/**
 * #605 (Paul, Dec 10): a thread per accepted `/challenge`, a "table" for the two players. Discord
 * REST with the ChallengeBot token, no gateway connection:
 *
 * - On Accept: a private thread in the challenge's channel ("Paul vs Ian"), or, where the bot
 *   can't make one, a public thread off the challenge message. Both players are added, and the
 *   Play link and match type are posted there.
 * - When the game ends: the result (winner and turn count) is posted, and the thread archived.
 * - A game nobody opened in 30 minutes: a short note, and the thread archived.
 * - In a DM (no server), or when Discord refuses (missing permission), there is no thread: the
 *   challenge message's Play button stays the whole story. A refusal is logged with its status,
 *   never a message's text.
 *
 * Threads are kept in memory, by game id: a restart forgets them (the thread then stays open).
 */

import type { VoiceTables } from "./discordTables.js";

const API = "https://discord.com/api/v10";
const PRIVATE_THREAD = 12;
/** Discord's auto-archive for an idle thread, in minutes (one day). */
const AUTO_ARCHIVE = 1440;

export interface ThreadOpen {
  gameId: string;
  guildId: string | null;
  channelId: string;
  messageId: string;
  players: { id: string; name: string }[];
  type: string;
  url: string;
}

export interface ChallengeThreads {
  /** Opens the thread (async, best effort); `false` when there's none to open (a DM). */
  open: (t: ThreadOpen) => Promise<boolean>;
  /** The game ended: the result in the thread, then archived. */
  ended: (gameId: string, text: string) => Promise<void>;
  /** The game was never opened: a note, then archived. */
  dropped: (gameId: string) => Promise<void>;
  /** Open threads by game id (tests). */
  threads: Map<string, string>;
}

export function createChallengeThreads({
  botToken,
  fetchImpl = fetch,
  log = (line: string) => console.log(line),
  tables,
}: {
  botToken: string;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
  /** Voice tables (Paul, Dec 20): a voice channel per game, its link posted in the thread. */
  tables?: VoiceTables;
}): ChallengeThreads {
  const threads = new Map<string, string>();
  const call = (path: string, method: string, body?: unknown) =>
    fetchImpl(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bot ${botToken}`,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const say = async (
    threadId: string,
    content: string,
    mentionIds: string[] = [],
  ) => {
    const res = await call(`/channels/${threadId}/messages`, "POST", {
      content,
      allowed_mentions: { users: mentionIds },
    });
    if (!res.ok) log(`GojiSim: challenge thread post failed (${res.status})`);
  };
  const archive = async (threadId: string) => {
    const res = await call(`/channels/${threadId}`, "PATCH", {
      archived: true,
    });
    if (!res.ok)
      log(`GojiSim: challenge thread archive failed (${res.status})`);
  };

  const open = async (t: ThreadOpen): Promise<boolean> => {
    if (!t.guildId) return false;
    const name = t.players
      .map((p) => p.name)
      .join(" vs ")
      .slice(0, 100);
    try {
      // A private thread where the bot may make one; else a public one off the message.
      let res = await call(`/channels/${t.channelId}/threads`, "POST", {
        name,
        type: PRIVATE_THREAD,
        invitable: false,
        auto_archive_duration: AUTO_ARCHIVE,
      });
      if (!res.ok) {
        log(
          `GojiSim: private challenge thread refused (${res.status}); trying a public one`,
        );
        res = await call(
          `/channels/${t.channelId}/messages/${t.messageId}/threads`,
          "POST",
          { name, auto_archive_duration: AUTO_ARCHIVE },
        );
      }
      if (!res.ok) {
        log(
          `GojiSim: no challenge thread (${res.status}); the Play button stands alone`,
        );
        return false;
      }
      const thread = (await res.json()) as { id?: unknown };
      if (typeof thread.id !== "string") return false;
      threads.set(t.gameId, thread.id);
      for (const p of t.players) {
        const added = await call(
          `/channels/${thread.id}/thread-members/${p.id}`,
          "PUT",
        );
        if (!added.ok)
          log(
            `GojiSim: adding a player to a challenge thread failed (${added.status})`,
          );
      }
      const table = tables
        ? await tables.open({
            gameId: t.gameId,
            guildId: t.guildId,
            players: t.players,
          })
        : null;
      await say(
        thread.id,
        `${t.players.map((p) => `<@${p.id}>`).join(" and ")}: your ${t.type} game is ready. Play: ${t.url}\n${table ? `Voice table (join to talk and play together): ${table}\n` : ""}Talk here while you play; I'll post the result when the game ends.`,
        t.players.map((p) => p.id),
      );
      return true;
    } catch (error) {
      log(`GojiSim: challenge thread failed: ${String(error).slice(0, 120)}`);
      return false;
    }
  };

  const close = async (gameId: string, text: string) => {
    if (tables) await tables.close(gameId);
    const threadId = threads.get(gameId);
    if (!threadId) return;
    threads.delete(gameId);
    try {
      await say(threadId, text);
      await archive(threadId);
    } catch (error) {
      log(
        `GojiSim: closing a challenge thread failed: ${String(error).slice(0, 120)}`,
      );
    }
  };

  return {
    open,
    ended: (gameId, text) => close(gameId, text),
    dropped: (gameId) =>
      close(
        gameId,
        "Nobody opened this game within 30 minutes, so it's closed.",
      ),
    threads,
  };
}

/** The result line for a finished game: the winner (or a draw / abandon) and the turn count. */
export function resultLine(r: {
  winner: string | null;
  reason: string;
  turns: number;
}): string {
  if (r.reason === "abandoned")
    return `The game was abandoned after ${r.turns} turns (both players gone).`;
  if (!r.winner) return `The game ended in a draw after ${r.turns} turns.`;
  const how =
    r.reason === "concession"
      ? " (concession)"
      : r.reason === "claim"
        ? " (the other player left)"
        : "";
  return `${r.winner} won${how} in ${r.turns} turns. GG!`;
}
