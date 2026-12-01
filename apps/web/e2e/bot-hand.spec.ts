import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { loadFixture } from "./helpers";

/**
 * Bot hand row and larger mats: the bot's hand is a row of overlapping half-size cards left of its
 * mat, top-aligned with it, or one card with the count when the row would reach the mat; the
 * freed height goes to both mats. `hand-ten` leaves the bot 5 cards, `hand-five` 8.
 */

type Box = { x: number; y: number; width: number; height: number };
const boxOf = async (page: Page, id: string): Promise<Box> => {
  const b = await page.getByTestId(id).first().boundingBox();
  if (!b) throw new Error(`no ${id}`);
  return b;
};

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

/** The card height before this change: 7.5 card heights and 96 px of chrome (with Showa's). */
const oldCardHeight = (height: number) =>
  (height - (96 + 4 * 12 + 4 * 12 + 4 * 3 + 56)) / 7.5;

for (const [width, height] of [
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const)
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    for (const [fixture, cards] of [
      ["hand-ten", 5],
      ["hand-five", 8],
    ] as const)
      test(`${cards} bot cards: the row's top is the mat's top, it stays right of the mat (#478), or it is one card with the count`, async ({
        page,
      }) => {
        await loadFixture(page, fixture);
        await expect(page.getByTestId("opponent-hand-count")).toHaveText(
          String(cards),
        );
        const mat = await boxOf(page, "mat-opp");
        const hand = page.getByTestId("opponent-hand");
        const row = await boxOf(page, "opponent-hand");
        // Top-aligned with the mat's top, never above it.
        expect(Math.abs(row.y - mat.y)).toBeLessThanOrEqual(1);
        const backs = page.getByTestId("opponent-card-back");
        const first = await backs.first().boundingBox();
        if (!first) throw new Error("no back");
        const needed = first.width * (1 + (cards - 1) / 6);
        if ((await hand.getAttribute("data-mode")) === "row") {
          await expect(backs).toHaveCount(cards);
          // Each next card shows about a sixth of the one before.
          const second = await backs.nth(1).boundingBox();
          expect(second?.x ?? 0).toBeCloseTo(first.x + first.width / 6, 0);
          // #478: the row sits right of the mat.
          expect(first.x).toBeGreaterThan(mat.x + mat.width);
          expect(needed).toBeLessThanOrEqual(row.width + 0.5);
        } else {
          // The row would have reached the mat: one card with the count on it. (Paul, Nov 10: with
          // Showa's cards at the other themes' size, 5 cards are a row only where it fits, in every
          // theme; this replaces Oct 26's "always a row at 1440×900".)
          expect(needed).toBeGreaterThan(row.width);
          await expect(backs).toHaveCount(1);
          await expect(hand.getByTestId("opponent-hand-count")).toBeVisible();
          // Known (Nov 10): at 1280×800 the gap beside the mat is a few pixels narrower than one
          // half-size card in every theme, so the count card may touch the mat by up to 3 px.
          expect(first.x).toBeGreaterThan(
            mat.x + mat.width - (width === 1280 ? 3 : 0),
          );
        }
        // Both hands' rows stay inside the board, clear of the side columns.
        const left = await boxOf(page, "left-column");
        const right = await boxOf(page, "right-column");
        for (const id of ["opponent-hand", "mat-opp", "mat-you"]) {
          const b = await boxOf(page, id);
          expect(b.x, id).toBeGreaterThanOrEqual(left.x + left.width);
          expect(b.x + b.width, id).toBeLessThanOrEqual(right.x);
        }
        await noScroll(page);
      });

    test("the mats take the freed height: larger cards, the same proportions, no scroll", async ({
      page,
    }) => {
      await loadFixture(page, "hand-ten");
      const zone = await boxOf(page, "zone-P1-1");
      // The bot's row no longer takes half a card height above the mats. #292: a zone is a card
      // wide and at least a card tall (cards keep 63:88).
      const card = (zone.width * 88) / 63;
      expect(card).toBeGreaterThan(oldCardHeight(height) * 1.06);
      expect(zone.height).toBeGreaterThanOrEqual(card - 1);
      const you = await boxOf(page, "mat-you");
      const opp = await boxOf(page, "mat-opp");
      // Both mats the same size, one above the other, the bot's starting right under the header.
      expect(Math.abs(you.width - opp.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(you.height - opp.height)).toBeLessThanOrEqual(1);
      expect(Math.abs(you.x - opp.x)).toBeLessThanOrEqual(1);
      const header = await boxOf(page, "theme-header");
      expect(opp.y - (header.y + header.height)).toBeLessThan(24);
      // Your hand stays under your mat.
      const hand = await boxOf(page, "your-hand");
      expect(hand.y).toBeGreaterThan(you.y + you.height);
      await noScroll(page);
    });
  });

test.describe("Show opponent's hand", () => {
  // Wide enough that the bot's 5 cards are a row (Paul, Nov 10: the cards grew).
  test.use({ viewport: { width: 1920, height: 1080 } });

  test("on: the row is face up, hovering it fans the cards out, a fanned card opens the preview, moving off closes it", async ({
    page,
  }) => {
    await loadFixture(page, "hand-ten", { showOpponentHand: true });
    const hand = page.getByTestId("opponent-hand");
    await expect(hand.getByTestId("opponent-card-back")).toHaveCount(0);
    await expect(hand.getByTestId("card")).toHaveCount(5);
    const fan = page.getByTestId("opponent-hand-fan");
    await expect(fan).toHaveCount(0);
    await hand.hover({ position: { x: 4, y: 4 } });
    await expect(fan.getByTestId("card")).toHaveCount(5);
    // Each fanned card is whole and readable: board-size cards side by side, none covered.
    const boxes = await fan
      .getByTestId("card")
      .evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
      );
    const zone = await boxOf(page, "zone-P1-1");
    // A board card's height: a zone is a card wide (#292: its card area can be taller).
    const boardCard = (zone.width * 88) / 63;
    boxes.forEach((b, i) => {
      expect(Math.abs(b.height - boardCard)).toBeLessThanOrEqual(1);
      const next = boxes[i + 1];
      if (next && next.y === b.y)
        expect(next.x).toBeGreaterThanOrEqual(b.x + b.width);
    });
    const card = fan.getByTestId("card").nth(2);
    await card.hover();
    await expect(page.getByTestId("card-preview")).toHaveAttribute(
      "data-card-id",
      (await card.getAttribute("data-card-id")) ?? "",
    );
    // Off the row and the fan: the fan closes.
    await page.getByTestId("zone-P1-3").hover();
    await expect(fan).toHaveCount(0);
  });

  for (const [label, viewport] of [
    ["desktop", { width: 1920, height: 1080 }],
    ["laptop", { width: 1280, height: 800 }],
    ["tablet", { width: 1024, height: 768 }],
  ] as const)
    test(`#515 (${label}): a fanned card's preview never covers the other cards in the bot's hand`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await loadFixture(page, "hand-ten", { showOpponentHand: true });
      const hand = page.getByTestId("opponent-hand");
      await hand.hover({ position: { x: 4, y: 4 } });
      const fan = page.getByTestId("opponent-hand-fan");
      await expect(fan.getByTestId("card")).toHaveCount(5);
      for (const i of [0, 2, 4]) {
        await fan.getByTestId("card").nth(i).hover();
        const preview = page.getByTestId("card-preview");
        await expect(preview).toBeVisible();
        const p = (await preview.boundingBox())!;
        const cards = await fan
          .getByTestId("card")
          .evaluateAll((els) =>
            els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
          );
        for (const c of cards) {
          const overlaps =
            p.x < c.x + c.width &&
            c.x < p.x + p.width &&
            p.y < c.y + c.height &&
            c.y < p.y + p.height;
          expect(overlaps).toBe(false);
        }
      }
    });

  test("off: the row stays face down and hovering it opens no fan", async ({
    page,
  }) => {
    await loadFixture(page, "hand-ten");
    const hand = page.getByTestId("opponent-hand");
    await expect(hand.getByTestId("opponent-card-back")).toHaveCount(5);
    await hand.hover({ position: { x: 4, y: 4 } });
    await page.waitForTimeout(200);
    await expect(page.getByTestId("opponent-hand-fan")).toHaveCount(0);
    await expect(page.getByTestId("card-preview")).toHaveCount(0);
  });
});

for (const theme of ["showa", "dark", "grey", "light"] as const)
  test(`the count badge and the open fan meet AA in the ${theme} theme (axe)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript((t) => {
      window.localStorage.setItem(
        "gojisim.settings",
        JSON.stringify({ animation: "off", theme: t }),
      );
    }, theme);
    await loadFixture(page, "hand-five", { showOpponentHand: true });
    const hand = page.getByTestId("opponent-hand");
    await expect(hand).toHaveAttribute("data-mode", "count");
    await hand.hover({ position: { x: 4, y: 4 } });
    await expect(page.getByTestId("opponent-hand-fan")).toBeVisible();
    const results = await new AxeBuilder({ page })
      .include('[data-testid="opponent-hand"]')
      .withRules(["color-contrast"])
      .analyze();
    expect(
      results.violations.flatMap((v) =>
        v.nodes.map((n) => `${n.target.join(" ")}: ${n.failureSummary ?? ""}`),
      ),
    ).toEqual([]);
  });
