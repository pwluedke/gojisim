import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { sessionFromRecord } from "../game/session";
import { BattleLog } from "./BattleLog";
import { buildLog, type LogLine } from "./logLines";
import { logFileName, logLineText, logText } from "./logText";

/** #768 (Paul, Dec 22): the game-over screen's Download game log, as text. */

const fixture = (name: string) =>
  sessionFromRecord(
    readFileSync(
      new URL(`../../e2e/fixtures/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
const names = (id: string) => (id === "P1" ? "You" : "Bot");

/** One log line as the battle log draws it: its tag word (`data-label`), then its text. */
function onScreen(line: LogLine, showRules = false): string {
  const html = renderToStaticMarkup(
    createElement(BattleLog, {
      lines: [line],
      viewing: null,
      showRules,
      onSelect: () => undefined,
    }),
  );
  const label = /data-label="([^"]*)"/.exec(html)?.[1];
  const text = html
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
  return label ? `${label} ${text}` : text;
}

/** The export's line in the same shape: brackets and the turn marker's equals signs dropped. */
const plain = (text: string) =>
  text
    .replace(/^\(undone\) /, "")
    .replace(/^\[(\w+)\] /, "$1 ")
    .replace(/^== (.*) ==$/, "$1");

describe("#768: the game log as text", () => {
  const session = fixture("search");
  const lines = buildLog(session, "P1", names);

  it("every line matches the battle log on screen, word for word, in order", () => {
    expect(lines.length).toBeGreaterThan(10);
    for (const line of lines)
      expect(plain(logLineText(line))).toBe(onScreen(line));
  });

  it("with rule numbers shown, each line ends with its rule, as on screen", () => {
    const ruled = lines.filter((l) => l.kind !== "turn" && l.rule);
    expect(ruled.length).toBeGreaterThan(0);
    for (const line of ruled)
      expect(plain(logLineText(line, true))).toBe(onScreen(line, true));
  });

  it("the file: the title first, the setup lines, a blank line before each turn marker, card names written out", () => {
    const text = logText(lines, "GojiSim game log, 2026-12-22: A vs B");
    const rows = text.split("\n");
    expect(rows[0]).toBe("GojiSim game log, 2026-12-22: A vs B");
    // The setup lines (the opening hands) come before turn 1.
    const first = rows.findIndex((r) => r.startsWith("== Turn 1"));
    expect(rows[first]).toMatch(/^== Turn 1: (You|Bot) ==$/);
    expect(rows[first - 1]).toBe("");
    expect(text.endsWith("\n")).toBe(true);
    const turns = lines.filter((l) => l.kind === "turn").length;
    expect(rows.filter((r) => r.startsWith("== Turn ")).length).toBe(turns);
    // Cards are names, never ids or objects.
    expect(text).not.toMatch(/\[object Object\]|undefined/);
  });

  it("only what the battle log shows: the same lines, nothing added from the record", () => {
    const text = logText(lines, "title");
    const body = text.split("\n").filter((r) => r !== "" && r !== "title");
    expect(body).toEqual(lines.map((l) => logLineText(l)));
  });

  it("names the file gojisim-<date>-<my deck>-vs-<their deck>.txt", () => {
    const day = new Date(2026, 11, 22, 23, 30);
    expect(logFileName(day, "Godzilla (Starter)", "King Ghidorah's Deck")).toBe(
      "gojisim-2026-12-22-godzilla-starter-vs-king-ghidorah-s-deck.txt",
    );
    expect(logFileName(day, undefined, "")).toBe(
      "gojisim-2026-12-22-deck-vs-deck.txt",
    );
  });
});
