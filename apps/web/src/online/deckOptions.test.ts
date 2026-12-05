import { describe, expect, it } from "vitest";
import type { AccountDeck } from "../game/accountSync";
import { accountDeckOptions, optionText, STARTERS } from "./deckOptions";

const deck = (
  id: string,
  name: string,
  tagLine: string | null,
  deleted = false,
): AccountDeck => ({
  id,
  name,
  list: [
    `[deck] ${name}`,
    ...(tagLine === null ? [] : [`tags: ${tagLine}`]),
    "[monster deck]",
    "1 EBP02-024",
    "[main deck]",
    "2 EBP02-027",
  ].join("\n"),
  updatedAt: "2026-11-30T00:00:00Z",
  deleted,
});

describe("the Online deck picker's entries (#513)", () => {
  it("labels a deck with its name and its tag line's tags, never its list", () => {
    const [option] = accountDeckOptions([
      deck("a", "Tangler", "Meta, Bot training"),
    ]);
    expect(option?.tags).toEqual(["Meta", "Bot training"]);
    expect(optionText(option!)).toBe("Tangler (Meta, Bot training)");
  });

  it("shows only the name for a deck with no tags line", () => {
    const [option] = accountDeckOptions([deck("a", "SpaceG", null)]);
    expect(option?.tags).toEqual([]);
    expect(optionText(option!)).toBe("SpaceG");
  });

  it("drops deleted decks and sorts the rest by name", () => {
    const options = accountDeckOptions([
      deck("b", "Wrangler", null),
      deck("c", "Gone", null, true),
      deck("a", "Monster X", "Meta"),
    ]);
    expect(options.map((o) => o.key)).toEqual(["mine:a", "mine:b"]);
    expect(options[0]?.choice).toEqual({ source: "mine", id: "a" });
  });

  it("labels the starters by set", () => {
    expect(STARTERS.map(optionText)).toEqual([
      "ESD01 - Godzilla Minus One",
      "ESD02 - Heisei Series Godzilla",
      "ESD03 - Godzilla Red",
      "ESD04 - Destoroyah Blue",
      "ESD05 - King Ghidorah Green",
    ]);
  });
});
