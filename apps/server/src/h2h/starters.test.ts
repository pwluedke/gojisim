import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { resolveDeck } from "./decks.js";

/** An online player's starter pick, as the client sends it (no database needed). */
const pick = (set: string) =>
  resolveDeck(
    null as unknown as DatabaseSync,
    "nobody",
    { source: "official", set },
    "tournament",
    new Date("2026-12-04"),
  );

describe("online starter decks", () => {
  it("ESD03 Godzilla Red, ESD04 Destoroyah Blue and ESD05 King Ghidorah Green (Paul, Dec 4, 2026) can be picked online, like ESD01 and ESD02", () => {
    const names: Record<string, string> = {
      ESD01: "ESD01 - Godzilla Minus One",
      ESD02: "ESD02 - Heisei Series Godzilla",
      ESD03: "ESD03 - Godzilla Red",
      ESD04: "ESD04 - Destoroyah Blue",
      ESD05: "ESD05 - King Ghidorah Green",
    };
    for (const set of ["ESD01", "ESD02", "ESD03", "ESD04", "ESD05"]) {
      const found = pick(set);
      expect(found.ok).toBe(true);
      if (found.ok)
        expect(found.deckName).toBe(names[set] ?? `${set} official`);
    }
  });

  it("a set with no starter file is refused", () => {
    expect(pick("ESD06")).toEqual({ ok: false, error: "bad-deck" });
    expect(pick("toString")).toEqual({ ok: false, error: "bad-deck" });
  });
});
