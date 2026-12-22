import type { LogLine, LogTag } from "./logLines";

/**
 * #768 (Paul, Dec 22): the battle log as plain text, for the game-over screen's Download game log.
 * It's the lines the player saw: the same `buildLog` lines the battle log shows, so nothing hidden
 * (the opponent's hand, deck order) gets in. Turn markers stay, card names are written out, and
 * each line keeps its tag word (Play, Destroy…).
 */

/** Each tag's word, as the battle log shows it (M5h #4). */
export const TAG_WORDS: Record<LogTag, string> = {
  destroy: "Destroy",
  rage: "Rage",
  draw: "Draw",
  search: "Search",
  reveal: "Reveal",
  mill: "Mill",
  play: "Play",
  invade: "Invade",
  counter: "Counter",
  combo: "Combo",
};

/** One log line as text: the tag word in brackets, the line, and its rule number if shown. */
export function logLineText(line: LogLine, showRules = false): string {
  const text = line.parts
    .map((part) => (typeof part === "string" ? part : part.card.name))
    .join("")
    .trim();
  if (line.kind === "turn") return `== ${text} ==`;
  const tag = line.tag ? `[${TAG_WORDS[line.tag]}] ` : "";
  const undone = line.kind === "undone" ? "(undone) " : "";
  const rule = showRules && line.rule ? ` [${line.rule}]` : "";
  return `${undone}${tag}${text}${rule}`;
}

/** The whole log as a text file: a title line, then the log, a blank line before each turn. */
export function logText(
  lines: readonly LogLine[],
  title: string,
  showRules = false,
): string {
  const out = [title];
  for (const line of lines) {
    if (line.kind === "turn") out.push("");
    out.push(logLineText(line, showRules));
  }
  return `${out.join("\n")}\n`;
}

/** A deck name as a file name part: lowercase letters and digits, joined by hyphens. */
function slug(name: string | undefined): string {
  const s = (name ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "deck";
}

/** The file's local date, as YYYY-MM-DD. */
export function localDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `gojisim-<date>-<my deck>-vs-<their deck>.txt` (#768). */
export function logFileName(
  date: Date,
  myDeck: string | undefined,
  theirDeck: string | undefined,
): string {
  return `gojisim-${localDate(date)}-${slug(myDeck)}-vs-${slug(theirDeck)}.txt`;
}
