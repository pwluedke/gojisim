import { describe, expect, it } from "vitest";
import { getAllCards } from "../src/allCards";
import { findCardByNumber, parseDeckList } from "../src/deckLists";
import { allCardsLegalFrom, getNotYetLegal } from "../src/releaseDates";
import { type Deck, validateDeck } from "../src/validate";

/**
 * ESD05-005 Engineered Future (English starter ESD05, Dec 4, 2026), first entered on Nov 4 from the
 * Japanese SD05-005 仕組まれた未来 (SD05, Nov 6) as "Constructed Future". Paul, Dec 4: ESD05-005 is
 * the main number; the Japanese prints SD05-005 and SD05-005+ are linked to it. Tournament-legal
 * from Dec 4, 2026.
 */

const card = (n: string) => {
  const found = findCardByNumber(n);
  if (!found) throw new Error(`no ${n}`);
  return found;
};
const failuresOf = (deck: Deck, asOf: string, rule: string) =>
  validateDeck(deck, new Date(asOf)).failures.filter((f) => f.rule === rule);

describe("ESD05-005 Engineered Future", () => {
  it("is a White rank 6 strategy card with invasion icon 2; its SP ESD05-005+ and the Japanese prints SD05-005 and SD05-005+ are linked to it", () => {
    const base = card("ESD05-005");
    expect(base).toMatchObject({
      name: "Engineered Future",
      type: "Strategy",
      colors: ["White"],
      rank: 6,
      invadeZones: 2,
      isParallel: false,
    });
    expect(base.notes).toContain("仕組まれた未来");
    expect(base.text).toBe(
      "[destroy] 3 of your battle cards in your zones, starting with the lowest rank. If you [destroy] 3 cards this way, play 1 battle card with the highest rank from your discard pile.",
    );
    expect(card("ESD05-005+")).toMatchObject({
      isParallel: true,
      parentId: base.id,
      deckCardNumber: "ESD05-005",
      rarity: "SP",
    });
    for (const n of ["SD05-005", "SD05-005+"])
      expect(card(n)).toMatchObject({
        parentId: base.id,
        deckCardNumber: "ESD05-005",
        name: "Engineered Future",
      });
    expect(
      getAllCards()
        .filter((c) => c.deckCardNumber === "ESD05-005")
        .map((c) => c.cardNumber)
        .sort(),
    ).toEqual(["ESD05-005", "ESD05-005+", "SD05-005", "SD05-005+"]);
  });

  it("6.1.1.4.1: the English and Japanese prints resolve in a deck list (old lists that say SD05-005 too) and count as one card", () => {
    const { decks, errors } = parseDeckList(
      ["[deck] Engineered", "[main deck]", "3 SD05-005", "2 ESD05-005+"].join(
        "\n",
      ),
    );
    expect(errors).toEqual([]);
    const deck = decks[0] as Deck;
    expect(deck.mainDeck.map((c) => c.deckCardNumber)).toEqual(
      Array(5).fill("ESD05-005"),
    );
    expect(failuresOf(deck, "2026-12-04", "6.1.1.4")).toHaveLength(1);
  });

  it("6.1.1.2.2: counts toward the 10 invasion icon 2 cards", () => {
    const icon2 = getAllCards().find(
      (c) => c.invadeZones === 2 && c.type === "Battle" && c.parentId === null,
    );
    if (!icon2) throw new Error("no icon 2 battle card");
    const ten: Deck = {
      monsterDeck: [],
      mainDeck: [
        ...Array(10).fill(icon2),
        ...Array(40).fill(card("ESD01-016")),
      ],
    };
    expect(failuresOf(ten, "2026-12-04", "6.1.1.2.2")).toEqual([]);
    const eleven: Deck = {
      monsterDeck: [],
      mainDeck: [...ten.mainDeck.slice(0, 49), card("ESD05-005")],
    };
    expect(eleven.mainDeck.filter((c) => c.invadeZones === 2)).toHaveLength(11);
    expect(failuresOf(eleven, "2026-12-04", "6.1.1.2.2")).toHaveLength(1);
  });

  it("isn't tournament-legal before Dec 4, 2026, and is from that day", () => {
    const deck: Deck = { monsterDeck: [], mainDeck: [card("SD05-005+")] };
    // The date is the card's (`deckCardNumber`), whichever print the deck holds.
    const before = failuresOf(deck, "2026-12-03", "Release date");
    expect(before).toHaveLength(1);
    expect(before[0]?.reasons).toEqual([
      "Engineered Future (ESD05-005): tournament-legal from Dec 4, 2026",
    ]);
    expect(failuresOf(deck, "2026-12-04", "Release date")).toEqual([]);
    expect(getNotYetLegal("ESD05-005", new Date("2026-11-04"))).toBe(
      "2026-12-04",
    );
    expect(getNotYetLegal("ESD01-016", new Date("2026-11-04"))).toBeNull();
  });

  it("tools check legality on the day every card is out: the latest release date (Set 5's Dec 18, 2026) until then, today after", () => {
    expect(
      allCardsLegalFrom(new Date("2026-11-04T12:00:00Z")).toISOString(),
    ).toBe("2026-12-18T00:00:00.000Z");
    const later = new Date("2027-01-10T00:00:00Z");
    expect(allCardsLegalFrom(later)).toBe(later);
  });
});
