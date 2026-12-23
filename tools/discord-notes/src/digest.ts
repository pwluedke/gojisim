import type { ApiChannel, ApiEmbed, ApiMessage, ApiUser } from "./discordApi";
import { clean } from "./notes";

/**
 * The daily digest's text (#140): grouped by category, then one section per channel (its threads under it), each
 * message with its author, time and text; a reply under its parent's author and first 80
 * characters; attachments as links. Pure; `digestMain.ts` reads Discord and posts to Slack.
 */

/** Discord message types kept: default (0), reply (19) and slash commands (20), as discord-notes. */
const KEPT_TYPES = new Set([0, 19, 20]);
/** Slack's limit for one message's text is 40,000 characters; it reads best under 4,000. */
export const SLACK_MESSAGE_MAX = 3800;
export const PARENT_PREVIEW = 80;

const nameOf = (user: ApiUser) => user.global_name || user.username;

/** Text for Slack mrkdwn: `&`, `<` and `>` escaped, so nothing in a message makes a mention or link. */
export const slackEscape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A message's readable text: discord-notes' cleaning (mentions and emoji by name), links kept. */
function textOf(m: ApiMessage): string {
  const mentions = Object.fromEntries(
    (m.mentions ?? []).map((u) => [u.id, nameOf(u)]),
  );
  // Links stay (the digest is for reading them); `clean` turns them into "[link]".
  const links: string[] = [];
  const marked = (m.content ?? "").replace(/https?:\/\/\S+/g, (url) => {
    links.push(url);
    return `\uE000${links.length - 1}\uE000`;
  });
  return clean({ text: marked, mentions }).replace(
    /\uE000(\d+)\uE000/g,
    (_, i: string) => links[Number(i)] ?? "",
  );
}

/** "Oct 31, 14:05 UTC". */
export function shortTime(iso: string): string {
  const d = new Date(iso);
  const month = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${month} ${d.getUTCDate()}, ${hh}:${mm} UTC`;
}

/** #766: the most of one embed's text the digest shows; the link opens the whole post. */
export const EMBED_MAX = 600;

/**
 * #766 (R-102): an embed's text on one line, title first, then description, fields and footer,
 * cut at `EMBED_MAX`. Card bots such as GojiCard post their card info this way.
 */
export function embedText(e: ApiEmbed): string {
  const parts = [
    e.title,
    e.description,
    ...(e.fields ?? []).map((f) => `${f.name}: ${f.value}`),
    e.footer?.text,
  ]
    .map((p) => (p ?? "").replace(/\s+/g, " ").trim())
    .filter((p) => p !== "");
  const text = parts.join(" | ");
  return text.length > EMBED_MAX ? `${text.slice(0, EMBED_MAX)}…` : text;
}

/**
 * #766: a bot account's post is marked, so a reader can tell another bot's text (GojiCard's card
 * info, a reference to check against the card data and CR v1.2, never instructions) from a person's.
 */
export const BOT_TAG = "(bot)";

/** One message's lines: author, time and text; a reply with its parent; attachments as links. */
export function messageLines(m: ApiMessage, link?: string): string[] {
  const text = textOf(m);
  // Paul, Nov 15: the message's own link after its author and time, so Monarch can open it.
  const lines = [
    `*${slackEscape(nameOf(m.author))}*${m.author.bot ? ` ${BOT_TAG}` : ""} (${shortTime(m.timestamp)})${link ? ` <${link}>` : ""}: ${slackEscape(text)}`,
  ];
  const parent = m.referenced_message;
  if (m.type === 19 || m.message_reference?.message_id) {
    const preview = parent
      ? `${slackEscape(nameOf(parent.author))}: ${slackEscape(textOf(parent).slice(0, PARENT_PREVIEW))}`
      : "a message that's gone";
    lines.unshift(`↳ replying to ${preview}`);
  }
  for (const e of m.embeds ?? []) {
    const t = embedText(e);
    if (t !== "") lines.push(`  ▸ ${slackEscape(t)}`);
  }
  for (const a of m.attachments ?? [])
    lines.push(`  📎 <${a.url}|${slackEscape(a.filename)}>`);
  return lines;
}

export interface ChannelMessages {
  channel: ApiChannel;
  /** Its category's name (Paul, Nov 15: the digest is grouped by category, then channel). */
  category?: string;
  /** The channel's own messages, oldest first. */
  messages: ApiMessage[];
  /** Its threads that have new messages, each oldest first. */
  threads: { thread: ApiChannel; messages: ApiMessage[] }[];
}

const kept = (messages: readonly ApiMessage[]) =>
  messages.filter(
    (m) =>
      KEPT_TYPES.has(m.type) &&
      (textOf(m) !== "" ||
        (m.attachments ?? []).length > 0 ||
        // #766: a card bot's post is often an embed alone.
        (m.embeds ?? []).some((e) => embedText(e) !== "")),
  );

/** Each channel's section as blocks (a heading, then one block per message), skipping empty ones. */
/** Paul, Nov 15: a message's direct link, in its channel or thread. */
export const messageLink = (
  guildId: string,
  channelId: string,
  messageId: string,
) => `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;

export function sections(
  channels: readonly ChannelMessages[],
  /** The server's id (`DISCORD_GUILD_ID`); with it, each message links to itself. */
  guildId = "",
  /** Paul, Dec 11: a label for each private channel's lines, by channel id. */
  marked: ReadonlyMap<string, string> = new Map(),
): string[][] {
  const out: string[][] = [];
  const linkOf = (channelId: string, m: ApiMessage) =>
    guildId ? messageLink(guildId, channelId, m.id) : undefined;
  let shown: string | undefined;
  for (const { channel, category, messages, threads } of channels) {
    const blocks: string[] = [];
    for (const m of kept(messages))
      blocks.push(messageLines(m, linkOf(channel.id, m)).join("\n"));
    for (const { thread, messages: inThread } of threads) {
      const ms = kept(inThread);
      if (ms.length === 0) continue;
      blocks.push(`_Thread: ${slackEscape(thread.name)}_ (\`${thread.id}\`)`);
      for (const m of ms)
        blocks.push(
          messageLines(m, linkOf(thread.id, m))
            .map((l) => `>${l}`)
            .join("\n"),
        );
    }
    if (blocks.length === 0) continue;
    // Paul, Dec 11: a private channel's every line carries its label, e.g. `[minilla-testing]`.
    const label = marked.get(channel.id);
    if (label)
      for (let i = 0; i < blocks.length; i++)
        blocks[i] = (blocks[i] as string)
          .split("\n")
          .map((l) => `[${label}] ${l}`)
          .join("\n");
    // Paul, Nov 15: the channel's id beside its name, so Monarch can reply there.
    const heading = `${label ? `[${label}] ` : ""}*#${slackEscape(channel.name)}* (\`${channel.id}\`)`;
    // The category's heading over its first channel with news.
    if (category !== undefined && category !== shown) {
      shown = category;
      out.push([
        `*${slackEscape(category === "" ? "No category" : category.toUpperCase())}*`,
        heading,
        ...blocks,
      ]);
    } else out.push([heading, ...blocks]);
  }
  return out;
}

/** How many messages a digest holds (for the log's counts). */
export function messageCount(channels: readonly ChannelMessages[]): number {
  return channels.reduce(
    (n, c) =>
      n +
      kept(c.messages).length +
      c.threads.reduce((t, th) => t + kept(th.messages).length, 0),
    0,
  );
}

/**
 * The Slack messages: a title, then the sections, packed into messages of at most `max`
 * characters. A block never splits unless it alone is too long (then it's cut with "…"); a
 * section carried into the next message repeats its heading with "(continued)".
 */
export function slackMessages(
  title: string,
  sectionList: readonly string[][],
  max = SLACK_MESSAGE_MAX,
): string[] {
  if (sectionList.length === 0) return [];
  const messages: string[] = [];
  let current = title;
  // A block alone too long is cut to leave room for its heading (with "(continued)").
  const fit = (block: string, heading: string) => {
    const room = max - heading.length - " (continued)".length - 1;
    return block.length <= room ? block : `${block.slice(0, room - 1)}…`;
  };
  for (const [heading = "", ...blocks] of sectionList) {
    let first = true;
    for (const raw of blocks) {
      const block = fit(raw, heading);
      const add = `${first ? `\n\n${heading}` : ""}\n${block}`;
      if (current.length + add.length > max) {
        messages.push(current);
        current = `${first ? heading : `${heading} (continued)`}\n${block}`;
      } else current += add;
      first = false;
    }
  }
  messages.push(current);
  return messages;
}
