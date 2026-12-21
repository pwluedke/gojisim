import type { Card } from "@gojisim/cards";
import { describe, expect, it } from "vitest";
import {
  columnsFor,
  deckImageLayout,
  deckImageName,
  IMAGE_WIDTH,
  type PlacedCard,
} from "./deckImage";

/** Made-up cards: only what the layout reads. */
const card = (n: number, rank: number | null = null): Card =>
  ({
    id: n,
    cardNumber: `ZZZ01-${String(n).padStart(3, "0")}`,
    name: `Card ${String(n).padStart(3, "0")}`,
    rank,
  }) as Card;
const copies = (c: Card, n: number) => Array.from({ length: n }, () => c);
const monsters = [4, 2, 1, 3].map((rank) => card(rank, rank));

const inside = (cards: readonly PlacedCard[], height: number) =>
  cards.every(
    (c) =>
      c.x >= 0 &&
      c.y >= 0 &&
      c.x + c.width <= IMAGE_WIDTH &&
      c.y + c.height <= height,
  );
const overlap = (cards: readonly PlacedCard[]) =>
  cards.some((a, i) =>
    cards
      .slice(i + 1)
      .some(
        (b) =>
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height,
      ),
  );

describe("#759: the deck picture's layout", () => {
  it("4 + 50: the monster deck in one row by rank, then each main deck print with its count", () => {
    const main = [
      ...copies(card(50), 2),
      ...Array.from({ length: 12 }, (_, i) =>
        copies(card(30 - i, 12 - i), 4),
      ).flat(),
    ];
    const { cards, labels, height } = deckImageLayout({
      name: "Made up",
      monsterDeck: monsters,
      mainDeck: main,
    });
    expect(labels.map((l) => l.text)).toEqual([
      "Monster deck (4)",
      "Main deck (50)",
    ]);
    const top = cards.slice(0, 4);
    expect(top.map((c) => c.card.rank)).toEqual([1, 2, 3, 4]);
    expect(top.every((c) => c.count === null)).toBe(true);
    expect(new Set(top.map((c) => c.y)).size).toBe(1);
    const grid = cards.slice(4);
    // The deck builder's order: by rank, cards without one last.
    expect(grid.map((c) => c.card.rank)).toEqual([
      ...Array.from({ length: 12 }, (_, i) => i + 1),
      null,
    ]);
    expect(grid.map((c) => c.count)).toEqual([...Array(12).fill(4), 2]);
    expect(new Set(grid.map((c) => c.y)).size).toBe(2);
    expect(Math.min(...grid.map((c) => c.y))).toBeGreaterThan(
      (top[0]?.y ?? 0) + (top[0]?.height ?? 0),
    );
    expect(inside(cards, height)).toBe(true);
    expect(overlap(cards)).toBe(false);
  });

  it("50 single copies: ten a row, all in the picture", () => {
    const { cards, height } = deckImageLayout({
      name: "Singles",
      monsterDeck: monsters,
      mainDeck: Array.from({ length: 50 }, (_, i) => card(100 + i, 1)),
    });
    const grid = cards.slice(4);
    expect(grid).toHaveLength(50);
    expect(grid.every((c) => c.count === 1)).toBe(true);
    expect(new Set(grid.map((c) => c.x)).size).toBe(10);
    expect(new Set(grid.map((c) => c.y)).size).toBe(5);
    expect(inside(cards, height)).toBe(true);
    expect(overlap(cards)).toBe(false);
  });

  it("an unfinished deck leaves out an empty part", () => {
    const { cards, labels } = deckImageLayout({
      name: "",
      monsterDeck: [],
      mainDeck: copies(card(1), 3),
    });
    expect(labels.map((l) => l.text)).toEqual(["Main deck (3)"]);
    expect(cards.map((c) => c.count)).toEqual([3]);
  });

  it("a usual deck has fewer, larger cards", () => {
    expect([13, 21, 22, 32, 33, 50].map(columnsFor)).toEqual([
      7, 7, 8, 8, 10, 10,
    ]);
  });

  it("the file is named after the deck, without characters a file name can't hold", () => {
    expect(deckImageName("Made up", "png")).toBe("Made up.png");
    expect(deckImageName('A/B: "C"?', "jpg")).toBe("A-B- -C--.jpg");
    expect(deckImageName("  ", "png")).toBe("deck.png");
  });
});
