/**
 * Paul (Dec 11, 2026): feedback from a game with a custom set still in development goes only to
 * that set's owner, as a Discord DM from the GojiSim bot. Never to Discord #bugs, #bot-feedback
 * or #reports, Slack #gojisim-reports, or a public issue.
 *
 * The flag lives in the private repo (`packages/cards/data/private-sets.json`), so this repo keeps
 * no list of custom sets:
 *
 *   [{ "set": "<code>", "status": "in-dev", "feedbackTo": "<Discord user id>" }]
 *
 * A record holding a card of an in-dev set (the card's `set` in `private-cards.json`) has its
 * reports (Report bug, Bad Bot!/Good Bot!, in-app feedback, a crash) sent to `feedbackTo`: the same
 * content as the Slack #gojisim-reports post (reporter, bot level, decks with full lists, turn, the
 * note) and the record's id in `private-records`. A set made public has its cards in the public
 * card data, so its games are ordinary records and take the normal path.
 *
 * Each delivered report is remembered (`private-records/.feedback-delivered.json`, by record id and
 * report key), so an upload that repeats earlier reports sends only the new ones, and `backfill`
 * (run at the server's start) sends whatever was never delivered. A DM that fails is logged and
 * left for the next start; one line goes to #gojisim-dev with the record id and no card names.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  deckLists,
  gameContext,
  reportEntries,
  reportMessage,
  type ReporterDeckOf,
} from "./reports.js";

const API = "https://discord.com/api/v10";
const DATA = join("packages", "cards", "data");
/** Discord's message limit is 2000 characters. */
const DM_MAX = 1950;
const DELIVERED = ".feedback-delivered.json";

export interface PrivateSetFlag {
  set: string;
  status: string;
  feedbackTo?: string;
}

/** The in-dev flags and each private card's set, from the private repo's files in `dir`. */
export async function readSetFlags(dir: string): Promise<{
  flags: PrivateSetFlag[];
  setOf: Map<string, string>;
}> {
  const read = async (file: string) => {
    try {
      return JSON.parse(
        await readFile(join(dir, DATA, file), "utf8"),
      ) as unknown;
    } catch {
      return null;
    }
  };
  const flags = (await read("private-sets.json")) as PrivateSetFlag[] | null;
  const cards = (await read("private-cards.json")) as
    { deckCardNumber?: string; set?: string }[] | null;
  const setOf = new Map<string, string>();
  for (const card of Array.isArray(cards) ? cards : [])
    if (typeof card.deckCardNumber === "string" && typeof card.set === "string")
      setOf.set(card.deckCardNumber, card.set);
  return {
    flags: Array.isArray(flags)
      ? flags.filter(
          (f) => typeof f?.set === "string" && typeof f?.status === "string",
        )
      : [],
    setOf,
  };
}

/** Who gets a record's reports: the `feedbackTo` of the first in-dev set it holds a card of. */
export function inDevRecipient(
  record: unknown,
  { flags, setOf }: Awaited<ReturnType<typeof readSetFlags>>,
): { set: string; feedbackTo: string } | null {
  const decks = (record as { decks?: unknown } | null)?.decks;
  if (!Array.isArray(decks)) return null;
  const sets = new Set<string>();
  for (const deck of decks)
    for (const pile of ["monsterDeck", "mainDeck"]) {
      const cards = (deck as Record<string, unknown> | null)?.[pile];
      if (!Array.isArray(cards)) continue;
      for (const c of cards) {
        const n = (c as { deckCardNumber?: unknown } | null)?.deckCardNumber;
        const set = typeof n === "string" ? setOf.get(n) : undefined;
        if (set) sets.add(set);
      }
    }
  for (const flag of flags)
    if (
      flag.status === "in-dev" &&
      sets.has(flag.set) &&
      typeof flag.feedbackTo === "string" &&
      /^\d{5,30}$/.test(flag.feedbackTo)
    )
      return { set: flag.set, feedbackTo: flag.feedbackTo };
  return null;
}

/** `text` cut into pieces of at most `max` characters, at line breaks where it can. */
export function chunks(text: string, max = DM_MAX): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let at = rest.lastIndexOf("\n", max);
    if (at < max / 2) at = max;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).replace(/^\n/, "");
  }
  if (rest) out.push(rest);
  return out;
}

export interface PrivateFeedbackOptions {
  /** The private repo's files (`PRIVATE_SET_DIR`). */
  privateSetDir: string;
  /** The private games' folder (`private-records`). */
  privateRecordsDir: string;
  /** `DISCORD_BOT_TOKEN`: the GojiSim bot that sends the DM. Without it nothing is sent. */
  botToken: string | undefined;
  /** `SLACK_DEV_WEBHOOK_URL`: the one-line note when a DM can't be delivered. */
  devWebhook?: string | undefined;
  /** A signed-in reporter's Discord id, shown in the DM as in the Slack post. */
  discordIdOf?: (playerId: string) => string | null;
  reporterDeckOf?: ReporterDeckOf;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
}

export function createPrivateFeedback({
  privateSetDir,
  privateRecordsDir,
  botToken,
  devWebhook,
  discordIdOf,
  reporterDeckOf,
  fetchImpl = fetch,
  log = (line) => console.warn(line),
}: PrivateFeedbackOptions) {
  const deliveredFile = join(privateRecordsDir, DELIVERED);
  let delivered: Promise<Set<string>> | null = null;
  const loadDelivered = () =>
    (delivered ??= readFile(deliveredFile, "utf8")
      .then((t) => new Set(JSON.parse(t) as string[]))
      .catch(() => new Set<string>()));
  const saveDelivered = async (keys: Set<string>) => {
    await mkdir(privateRecordsDir, { recursive: true });
    await writeFile(deliveredFile, JSON.stringify([...keys].sort()));
  };
  // One delivery at a time, so two uploads can't send the same report twice.
  let queue: Promise<unknown> = Promise.resolve();

  const dm = async (userId: string, messages: string[]): Promise<boolean> => {
    if (!botToken) {
      log(
        "GojiSim: DISCORD_BOT_TOKEN isn't set; a private-set report wasn't sent.",
      );
      return false;
    }
    const headers = {
      Authorization: `Bot ${botToken}`,
      "Content-Type": "application/json",
    };
    try {
      const open = await fetchImpl(`${API}/users/@me/channels`, {
        method: "POST",
        headers,
        body: JSON.stringify({ recipient_id: userId }),
      });
      if (!open.ok) {
        log(
          `GojiSim: opening a private-set feedback DM failed (${open.status}).`,
        );
        return false;
      }
      const { id } = (await open.json()) as { id?: unknown };
      if (typeof id !== "string") return false;
      for (const content of messages) {
        const sent = await fetchImpl(`${API}/channels/${id}/messages`, {
          method: "POST",
          headers,
          body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        });
        if (!sent.ok) {
          log(`GojiSim: a private-set feedback DM failed (${sent.status}).`);
          return false;
        }
      }
      return true;
    } catch (error) {
      log(
        `GojiSim: a private-set feedback DM failed (${error instanceof Error ? error.name : "error"}).`,
      );
      return false;
    }
  };

  const undelivered = async (recordId: string) => {
    if (!devWebhook) return;
    try {
      await fetchImpl(devWebhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `[GojiSim] A private-set report could not be delivered (record ${recordId}).`,
        }),
      });
    } catch {
      // Logged above already.
    }
  };

  /** Sends a stored private game's undelivered reports, if it holds an in-dev set's card. */
  const deliver = async (
    record: unknown,
    recordId: string,
  ): Promise<number> => {
    const entries = reportEntries(record);
    if (entries.length === 0) return 0;
    const recipient = inDevRecipient(record, await readSetFlags(privateSetDir));
    if (!recipient) return 0;
    const keys = await loadDelivered();
    const pending = entries.filter((e) => !keys.has(`${recordId}|${e.key}`));
    if (pending.length === 0) return 0;
    const game = gameContext(record);
    const playerId = (record as { playerId?: unknown } | null)?.playerId;
    const discordId =
      typeof playerId === "string" ? (discordIdOf?.(playerId) ?? null) : null;
    const decks = await deckLists(record, reporterDeckOf);
    const where = `private-records/${recordId}.json`;
    let sent = 0;
    for (const entry of pending) {
      const text = [
        reportMessage(entry.report, game, where, discordId),
        decks ? `**Decks**\n\`\`\`\n${decks}\n\`\`\`` : null,
      ]
        .filter(Boolean)
        .join("\n");
      if (await dm(recipient.feedbackTo, chunks(text))) {
        keys.add(`${recordId}|${entry.key}`);
        sent++;
      } else {
        await undelivered(recordId);
        break;
      }
    }
    if (sent > 0) await saveDelivered(keys);
    return sent;
  };

  const run = <T>(job: () => Promise<T>): Promise<T> => {
    const next = queue.then(job, job);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    /** After a private game is stored (`games.ts`); the upload doesn't wait for it. */
    onPrivateStored: (record: unknown, recordId: string) =>
      run(() => deliver(record, recordId)),
    /** At the server's start: the reports in `private-records` never delivered (Paul, Dec 11). */
    backfill: () =>
      run(async () => {
        let files: string[];
        try {
          files = (await readdir(privateRecordsDir)).filter(
            (f) => f.endsWith(".json") && f !== DELIVERED,
          );
        } catch {
          return 0;
        }
        let sent = 0;
        for (const file of files.sort()) {
          let record: unknown;
          try {
            record = JSON.parse(
              await readFile(join(privateRecordsDir, file), "utf8"),
            );
          } catch {
            continue;
          }
          sent += await deliver(record, file.replace(/\.json$/, ""));
        }
        return sent;
      }),
  };
}
