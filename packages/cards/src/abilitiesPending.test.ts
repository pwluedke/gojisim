import { readFileSync } from "node:fs";
import { describe, expect, it, onTestFinished } from "vitest";
import { getCardAbilities } from "./abilities";
import { ABILITIES_PENDING, isAbilitiesPending } from "./abilitiesPending";
import { getNotYetLegal } from "./releaseDates";
import type { Card } from "./schema";
import { validateDeck } from "./validate";

const cards = JSON.parse(
  readFileSync(new URL("../data/cards.json", import.meta.url), "utf8"),
) as Card[];
const base = (n: string) =>
  cards.find((c) => c.deckCardNumber === n && !c.isParallel) as Card;

describe("cards whose abilities aren't in the game yet (Set 5, Dec 17, 2026)", () => {
  it("the list is exactly the deck cards with no implemented ability entry (Rage cards aren't deck cards)", () => {
    const missing = new Set(
      cards
        .filter(
          (c) =>
            c.type !== "Rage" &&
            getCardAbilities(c.deckCardNumber).status !== "implemented",
        )
        .map((c) => c.deckCardNumber),
    );
    expect([...ABILITIES_PENDING].sort()).toEqual([...missing].sort());
  });

  it("a Set 5 deck card is pending exactly until its entry lands; older cards aren't", () => {
    const set5 = cards.filter((c) => c.set === "EBP05" && !c.isParallel);
    expect(set5.length).toBeGreaterThan(0);
    for (const c of set5)
      expect(isAbilitiesPending(c.deckCardNumber)).toBe(
        getCardAbilities(c.deckCardNumber).status !== "implemented",
      );
    // Dec 18: every Set 5 deck card has its entry; none is pending.
    expect(isAbilitiesPending("EBP05-049")).toBe(false);
    expect(isAbilitiesPending("EBP05-058")).toBe(false);
    expect(isAbilitiesPending("ESD01-001")).toBe(false);
    expect(isAbilitiesPending("EBP04-001")).toBe(false);
  });

  it('6.1 deck legality: a deck holding a pending card fails "Not playable yet", even once the set is legal', () => {
    // Every Set 5 card has its entry now (Dec 18): a Set 5 card stands in as pending for the test.
    const pending = cards.find(
      (c) => c.set === "EBP05" && !c.isParallel && c.type !== "Monster",
    );
    expect(pending).toBeDefined();
    const list = ABILITIES_PENDING as Set<string>;
    list.add(pending!.deckCardNumber);
    onTestFinished(() => {
      list.delete(pending!.deckCardNumber);
    });
    const legal = cards.filter((c) => c.set === "ESD01" && !c.isParallel);
    const monsters = legal.filter((c) => c.type === "Monster").slice(0, 4);
    const others = legal.filter((c) => c.type !== "Monster");
    const main: Card[] = [];
    for (const c of others)
      for (let i = 0; i < 4 && main.length < 46; i++) main.push(c);
    for (let i = 0; i < 4; i++) main.push(pending as Card);
    const day = new Date("2026-12-20T00:00:00Z");
    expect(getNotYetLegal(pending!.deckCardNumber, day)).toBeNull();
    const result = validateDeck({ mainDeck: main, monsterDeck: monsters }, day);
    expect(result.failures.map((f) => f.rule)).toContain("Not playable yet");
  });
});

describe("[overlord] (official glossary, Dec 17, 2026)", () => {
  it('6.1, glossary: an [overlord] card can only be in the monster deck; in the main deck the deck fails "Overlord"', () => {
    const legal = cards.filter((c) => c.set === "ESD01" && !c.isParallel);
    const monsters = legal.filter((c) => c.type === "Monster").slice(0, 4);
    const others = legal.filter((c) => c.type !== "Monster");
    const main: Card[] = [];
    for (const c of others)
      for (let i = 0; i < 4 && main.length < 49; i++) main.push(c);
    const day = new Date("2026-12-20T00:00:00Z");
    const rules = (deck: Card[]) =>
      validateDeck({ mainDeck: deck, monsterDeck: monsters }, day).failures.map(
        (f) => f.rule,
      );
    expect(rules(main)).not.toContain("Overlord");
    // Both Overlord monsters (EBP05-019 and EBP05-005) have the keyword in their data.
    expect(rules([...main, base("EBP05-019")])).toContain("Overlord");
    expect(rules([...main, base("EBP05-005")])).toContain("Overlord");
  });

  it("glossary [overlord]: a card whose text only names [overlord] isn't one: EBP05-053 Pulse of Destruction is legal in the main deck", () => {
    const legal = cards.filter((c) => c.set === "ESD01" && !c.isParallel);
    const monsters = legal.filter((c) => c.type === "Monster").slice(0, 4);
    const main: Card[] = [];
    for (const c of legal.filter((c) => c.type !== "Monster"))
      for (let i = 0; i < 4 && main.length < 49; i++) main.push(c);
    const day = new Date("2026-12-20T00:00:00Z");
    const rules = (deck: Card[]) =>
      validateDeck({ mainDeck: deck, monsterDeck: monsters }, day).failures.map(
        (f) => f.rule,
      );
    expect(base("EBP05-053").text).toContain("[overlord]");
    expect(rules([...main, base("EBP05-053")])).not.toContain("Overlord");
    // A card without ability data: [overlord] only when its text starts with the icon.
    const keywordLine = {
      ...base("EBP05-053"),
      deckCardNumber: "ZZ99-001",
      text: "[overlord] (Can only be put in your monster deck.)",
    };
    const namesIt = {
      ...base("EBP05-053"),
      deckCardNumber: "ZZ99-002",
      text: "If it has [overlord], draw 1 card.",
    };
    expect(rules([...main, keywordLine])).toContain("Overlord");
    expect(rules([...main, namesIt])).not.toContain("Overlord");
  });
});
