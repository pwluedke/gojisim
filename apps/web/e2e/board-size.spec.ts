import { expect, type Page, test } from "@playwright/test";
import { loadFixture } from "./helpers";

/**
 * The M5b fix (godzilla-sim formatting): every card is the full card image at one size derived
 * from the window, and the board never scrolls. The `hand-ten` fixture (M5h, replacing a hotseat
 * seed): P1, only passing against the Medium bot, holds 10 cards at its play timing.
 */
async function handOfTen(page: Page) {
  await loadFixture(page, "hand-ten");
  await expect(page.getByTestId("board")).toHaveAttribute("data-bottom", "P1");
  await expect(page.getByTestId("your-hand-count")).toHaveText("10");
}

async function noScroll(page: Page) {
  const [sw, sh, w, h] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.scrollHeight,
    window.innerWidth,
    window.innerHeight,
  ]);
  expect(sw).toBeLessThanOrEqual(w as number);
  expect(sh).toBeLessThanOrEqual(h as number);
}

for (const [width, height] of [
  [1440, 900],
  [1920, 1080],
  // #601 PR 4: Discord's Activity panel on desktop (the call area, and a small window's).
  [1280, 720],
  [960, 540],
  [800, 450],
] as const)
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test("a hand of 10: all 10 cards' left edges show, nothing clipped sideways, no scrolling", async ({
      page,
    }) => {
      await handOfTen(page);
      const strip = await page.getByTestId("hand-strip").boundingBox();
      const cards = page.getByTestId("hand-card");
      await expect(cards).toHaveCount(10);
      const boxes: ({
        x: number;
        y: number;
        width: number;
        height: number;
      } | null)[] = [];
      for (let i = 0; i < 10; i++) boxes.push(await cards.nth(i).boundingBox());
      if (!strip) throw new Error("no strip");
      boxes.forEach((box, i) => {
        if (!box) throw new Error(`no box for card ${i}`);
        // Inside the strip sideways; its top is the strip's, and the rest runs below the window's
        // edge (bottom-edge hand).
        expect(box.x).toBeGreaterThanOrEqual(strip.x);
        expect(box.x + box.width).toBeLessThanOrEqual(strip.x + strip.width);
        expect(Math.abs(box.y - strip.y)).toBeLessThanOrEqual(1);
        expect(box.y + box.height).toBeGreaterThan(height);
        // Its left edge shows: the next card starts to its right.
        const next = boxes[i + 1];
        if (next) expect(next.x).toBeGreaterThan(box.x + 8);
      });
      await noScroll(page);
    });

    test("every card is the full image of its card, one size on the board and in the hand (bottom-edge hand)", async ({
      page,
    }) => {
      await handOfTen(page);
      // The bot's battle cards are on the mat too (the fixture is a real game).
      const chips = await page.getByTestId("counter-power-chip").count();
      // Put a battle card on the mat.
      const lit = page.locator(
        '[data-testid="hand-card"][data-hand-lit="true"]',
      );
      // The first lit card that can go to a zone (strategy and monster cards light other areas).
      const zone = page.locator('[data-lit][data-target^="zone:"]').first();
      for (const card of await lit.all()) {
        await card.click();
        if (await zone.count()) break;
        await page.keyboard.press("Escape");
      }
      await zone.click();
      await expect(page.getByTestId("your-hand-count")).toHaveText("9");
      await expect(page.getByTestId("counter-power-chip")).toHaveCount(
        chips + 1,
      );
      await expect(page.getByTestId("threat-chip")).toHaveCount(2);

      const sizesOf = async (selector: string, expected?: number) => {
        const cards = page.getByTestId("board").locator(selector);
        if (expected !== undefined) expect(await cards.count()).toBe(expected);
        else expect(await cards.count()).toBeGreaterThanOrEqual(3);
        const sizes: { width: number; height: number }[] = [];
        for (const card of await cards.all()) {
          const cardId = await card.getAttribute("data-card-id");
          await expect(card.locator("img")).toHaveAttribute(
            "src",
            `/cards/${cardId}-thumb.webp`,
          );
          const box = await card.boundingBox();
          if (!box) throw new Error("no box for a card");
          sizes.push(box);
        }
        const first = sizes[0];
        if (!first) throw new Error("no cards");
        for (const box of sizes) {
          expect(Math.abs(box.width - first.width)).toBeLessThanOrEqual(1);
          expect(Math.abs(box.height - first.height)).toBeLessThanOrEqual(1);
        }
        // The printed card's aspect, 63:88.
        expect(Math.abs(first.width - (first.height * 63) / 88)).toBeLessThan(
          1,
        );
        return first;
      };
      // Every portrait card on the mats (the bot's too, and both monsters; strategy cards lie
      // sideways); 9 cards in the hand.
      const board = await sizesOf(
        '[data-testid="card"]:not([data-testid="opponent-hand"] *):not([data-testid="your-hand"] *):not([data-testid^="strategy-"] *)',
      );
      const hand = await sizesOf(
        '[data-testid="your-hand"] [data-testid="card"]',
        9,
      );
      // #163: the hand's cards are their own size, at least 1.3 times the board's, at most twice.
      expect(hand.height).toBeGreaterThanOrEqual(board.height * 1.3 - 1);
      expect(hand.height).toBeLessThanOrEqual(board.height * 2 + 1);
      // Mat cells are a card wide; #292: as tall as the window allows, never shorter than a card.
      const z1 = await page.getByTestId("zone-P1-1").boundingBox();
      expect(Math.abs((z1?.width ?? 0) - board.width)).toBeLessThanOrEqual(1);
      expect(z1?.height ?? 0).toBeGreaterThanOrEqual(board.height - 1);
      await noScroll(page);
    });

    test("M5d layout: prompt, phase and settings in the left column, the log in the right column, the hand centered under the mat", async ({
      page,
    }) => {
      await handOfTen(page);
      await expect(page.getByTestId("sidebar")).toHaveCount(0);
      // #298 (Paul, Dec 13): under 1200 px wide the log and fight card are a drawer, closed at
      // first; it opens over the board's right side.
      const narrow = width < 1200;
      if (narrow) {
        await expect(page.getByTestId("right-column")).toHaveAttribute(
          "data-collapsed",
          "true",
        );
        await page.getByTestId("log-expand").click();
      }
      const box = async (id: string) => {
        const b = await page.getByTestId(id).first().boundingBox();
        if (!b) throw new Error(`no ${id}`);
        return b;
      };
      const leftColumn = await box("left-column");
      const oppHand = await box("opponent-hand");
      const mat = await box("mat-you");
      const log = await box("log-panel");
      const right = await box("right-column");
      // The left column holds the prompt, the phase tracker and settings, left of the board, under
      // the theme's header bar if it has one (Showa Poster).
      const header = await page.getByTestId("theme-header").boundingBox();
      expect(leftColumn.x).toBeLessThanOrEqual(1);
      expect(leftColumn.height).toBeGreaterThan(
        (height - (header?.height ?? 0)) * 0.95,
      );
      for (const id of ["prompt", "phase-tracker", "settings"]) {
        const b = await box(id);
        expect(b.x).toBeGreaterThanOrEqual(leftColumn.x);
        expect(b.x + b.width).toBeLessThanOrEqual(
          leftColumn.x + leftColumn.width + 1,
        );
      }
      expect(oppHand.x).toBeGreaterThanOrEqual(leftColumn.x + leftColumn.width);
      expect(mat.x).toBeGreaterThanOrEqual(leftColumn.x + leftColumn.width);
      // The log fills the right column, right of the mats (narrow: the drawer at the window's
      // right edge, over the board).
      if (narrow)
        expect(Math.abs(right.x + right.width - width)).toBeLessThanOrEqual(1);
      else expect(log.x).toBeGreaterThanOrEqual(mat.x + mat.width);
      expect(log.x).toBeGreaterThanOrEqual(right.x);
      // Below the fight card (M5h #18), which is taller in Showa Poster.
      const fight = await box("fight-card");
      expect(log.height).toBeGreaterThan((right.height - fight.height) * 0.85);
      // The hand's cards are centered under the mat's columns.
      const cards = page.getByTestId("hand-card");
      const first = await cards.first().boundingBox();
      const last = await cards.last().boundingBox();
      if (!first || !last) throw new Error("no hand");
      // The mat's grid is centered in its element, and so are the hand's cards.
      const handCenter = (first.x + last.x + last.width) / 2;
      expect(
        Math.abs(handCenter - (mat.x + mat.width / 2)),
      ).toBeLessThanOrEqual(2);
      const left = await box("monster-deck-P1");
      const discard = await box("discard-P1");
      expect(
        Math.abs(handCenter - (left.x + discard.x + discard.width) / 2),
      ).toBeLessThanOrEqual(2);
      // The board uses the height: the hand strip ends near the bottom, without scrolling.
      const strip = await box("hand-strip");
      expect(strip.y + strip.height).toBeGreaterThan(height - 40);
      await noScroll(page);
      // The card preview covers the log while a card is previewed.
      await cards.first().hover();
      const preview = await box("card-preview");
      if (narrow) {
        // Narrow: the preview opens at the window's right edge, inside the window.
        expect(preview.x + preview.width).toBeLessThanOrEqual(width + 1);
      } else {
        expect(preview.x).toBeGreaterThanOrEqual(right.x);
        expect(preview.x + preview.width).toBeLessThanOrEqual(
          right.x + right.width + 1,
        );
      }
    });

    test("the playmat's arrows sit in the gaps, clear of every card and chip", async ({
      page,
    }) => {
      await handOfTen(page);
      // Path 1 to 8 (7 arrows) and counter moves 8 to 3, 7 to 4, 6 to 5, on both mats.
      await expect(page.getByTestId("path-arrow")).toHaveCount(14);
      await expect(page.getByTestId("counter-arrow")).toHaveCount(6);
      const cards = page.locator(
        '[data-testid^="mat-"] [data-testid="card"], [data-testid^="mat-"] [data-testid="pile-back"]',
      );
      const boxes: ({
        x: number;
        y: number;
        width: number;
        height: number;
      } | null)[] = [];
      for (let i = 0; i < (await cards.count()); i++)
        boxes.push(await cards.nth(i).boundingBox());
      expect(boxes.length).toBeGreaterThan(4);
      const arrows = page.locator(
        '[data-testid="path-arrow"], [data-testid="counter-arrow"]',
      );
      for (let i = 0; i < (await arrows.count()); i++) {
        const point = await arrows.nth(i).boundingBox();
        if (!point) throw new Error(`no arrow ${i}`);
        // The chevron reaches about 4 px around its point.
        for (const box of boxes) {
          if (!box) continue;
          const inside =
            point.x > box.x - 4 &&
            point.x < box.x + box.width + 4 &&
            point.y > box.y - 4 &&
            point.y < box.y + box.height + 4;
          expect(inside).toBe(false);
        }
      }
    });
  });

test.describe("#601 PR 4: inside a Discord Activity", () => {
  const note = (page: Page) =>
    page.evaluate(() => getComputedStyle(document.body, "::after").content);

  test("a panel too small for the board (picture-in-picture) shows the note; a big enough one doesn't", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 450 });
    await handOfTen(page);
    await page.evaluate(() => document.body.classList.add("gojisim-activity"));
    expect(await note(page)).toBe("none");
    await page.setViewportSize({ width: 400, height: 225 });
    expect(await note(page)).toBe(
      '"Make Discord\'s window bigger to play GojiSim."',
    );
    await page.setViewportSize({ width: 1280, height: 720 });
    expect(await note(page)).toBe("none");
  });

  test("outside Discord, a small window gets no note", async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 225 });
    await handOfTen(page);
    expect(await note(page)).toBe("none");
  });
});
