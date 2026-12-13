import { expect, type Page, test } from "@playwright/test";
import { loadFixture } from "./helpers";

/*
 * #298 PR 2 (phones; Paul, Dec 13: only what's needed to play): an iPhone in portrait and in
 * landscape, emulated as a phone (touch, a coarse pointer, the page's viewport). The page fits
 * the screen's width (a phone zooms out a page that's too wide), the board's cards are big
 * enough to tap, a turn is played by tapping alone, and Menu holds the rest.
 */

const fits = (page: Page, width: number) =>
  page.evaluate((w) => window.innerWidth === w, width);
const cardWidth = async (page: Page) =>
  (await page.getByTestId("zone-P1-1").boundingBox())?.width ?? 0;

for (const [name, width, height, minCard] of [
  // About 28 px before this PR in portrait, 30 in landscape.
  ["portrait", 390, 844, 44],
  ["landscape", 844, 390, 34],
] as const)
  test.describe(`iPhone ${name} (${width}x${height})`, () => {
    test.use({
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
    });

    test("the board, a choice and the zone prompt fit the screen's width, with cards big enough to tap", async ({
      page,
    }) => {
      for (const fixture of ["hand-five", "target", "zone"]) {
        await loadFixture(page, fixture);
        expect(await fits(page, width), fixture).toBe(true);
        expect(await cardWidth(page), fixture).toBeGreaterThan(minCard);
      }
    });

    test("the bar: the prompt's buttons and the phase chip; Concede, the tracker, Settings and the battle log are in Menu", async ({
      page,
    }) => {
      await loadFixture(page, "hand-five");
      await expect(page.getByTestId("pass")).toBeVisible();
      await expect(page.getByTestId("phase-chip")).toHaveText(/^T\d+ · Main/);
      for (const id of ["concede", "phase-tracker", "settings", "bar-log"])
        await expect(page.getByTestId(id), id).toBeHidden();
      // No log strip at the right: the board has the width.
      await expect(page.getByTestId("log-expand")).toBeHidden();
      await page.getByTestId("bar-menu").tap();
      for (const id of ["concede", "phase-tracker", "settings", "bar-log"])
        await expect(page.getByTestId(id), id).toBeVisible();
      // The battle log opens as the drawer over the board; Menu closes.
      await page.getByTestId("bar-log").tap();
      await expect(page.getByTestId("log-panel")).toBeVisible();
      await expect(page.getByTestId("left-column")).toHaveAttribute(
        "data-menu-open",
        "false",
      );
      await page.getByTestId("log-collapse").tap();
      await expect(page.getByTestId("log-panel")).toHaveCount(0);
    });

    test("a turn by tapping: a card from the hand onto a lit zone, then Pass", async ({
      page,
    }) => {
      await loadFixture(page, "hand-five");
      const hand = page.getByTestId("hand-card");
      const cards = await hand.count();
      await page
        .locator('[data-testid="hand-card"][data-playable="true"]')
        .first()
        // The hand's cards overlap on a phone: tap the card's visible left edge, as a thumb would.
        .tap({ position: { x: 6, y: 12 } });
      await page.locator('[data-lit="true"]').first().tap();
      const menu = page.getByTestId("action-menu-item");
      if (await menu.count()) await menu.first().tap();
      await expect(hand).toHaveCount(cards - 1);
      const turn = await page.getByTestId("phase-chip").textContent();
      await page.getByTestId("pass").tap();
      await page.getByTestId("confirm-yes").tap();
      await expect(page.getByTestId("phase-chip")).not.toHaveText(turn ?? "");
    });
  });

test.describe("iPhone portrait: the new game screen", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("fits the screen's width (the bot level buttons wrap)", async ({
    page,
  }) => {
    await page.goto("/play?mode=bot");
    await expect(page.getByTestId("start-game")).toBeVisible();
    expect(await fits(page, 390)).toBe(true);
  });
});
