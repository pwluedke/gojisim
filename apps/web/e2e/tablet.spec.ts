import { expect, type Page, test } from "@playwright/test";
import { loadFixture } from "./helpers";

/*
 * #298 (tablets, PR 1): the board on an iPad, landscape and portrait, with touch. No sideways
 * scroll, a board wide enough to play, a turn played by tapping alone, and a long press for the
 * card preview (touch screens have no hover).
 */

const noSidewaysScroll = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
const boardWidth = async (page: Page) =>
  (await page.getByTestId("mat-you").boundingBox())?.width ?? 0;

for (const [name, width, height, minBoard] of [
  // The board's width: the log drawer gives it the right column (about 378 px before, 623 now in
  // landscape); in portrait the top bar gives it the left one too (about 190 px before, 658 now).
  ["landscape", 1024, 768, 560],
  ["portrait", 768, 1024, 600],
] as const)
  test.describe(`iPad ${name} (${width}x${height}), touch`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    test("the board, a choice and the zone prompt fit without sideways scroll; the board is wide enough to play", async ({
      page,
    }) => {
      for (const fixture of ["hand-five", "target", "zone"]) {
        await loadFixture(page, fixture);
        expect(await noSidewaysScroll(page), fixture).toBe(true);
        expect(await boardWidth(page), fixture).toBeGreaterThan(minBoard);
      }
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
        .tap();
      await page.locator('[data-lit="true"]').first().tap();
      const menu = page.getByTestId("action-menu-item");
      if (await menu.count()) await menu.first().tap();
      await expect(hand).toHaveCount(cards - 1);
      const turn = await page.getByTestId("turn").textContent();
      await page.getByTestId("pass").tap();
      await page.getByTestId("confirm-yes").tap();
      await expect(page.getByTestId("turn")).not.toHaveText(turn ?? "");
    });

    test("a long press on a hand card opens its preview; lifting the finger closes it", async ({
      page,
    }) => {
      await loadFixture(page, "hand-five");
      const strip = page.locator('[data-testid="hand-card"] > div').last();
      const press = (type: string) =>
        strip.evaluate((el, t) => {
          el.dispatchEvent(
            new TouchEvent(t, { bubbles: true, cancelable: true }),
          );
        }, type);
      await press("touchstart");
      await expect(page.getByTestId("card-preview")).toBeVisible({
        timeout: 2000,
      });
      await press("touchend");
      await expect(page.getByTestId("card-preview")).toHaveCount(0);
    });

    test("Paul (Dec 13): the battle log and fight card are a drawer, closed at the start; opening it covers the board without shrinking it", async ({
      page,
    }) => {
      await loadFixture(page, "hand-five");
      const right = page.getByTestId("right-column");
      await expect(right).toHaveAttribute("data-collapsed", "true");
      await expect(page.getByTestId("log-panel")).toHaveCount(0);
      const before = await boardWidth(page);
      await page.getByTestId("log-expand").tap();
      await expect(page.getByTestId("log-panel")).toBeVisible();
      await expect(right).toHaveAttribute("data-drawer", "open");
      expect(await boardWidth(page)).toBe(before);
      await page.getByTestId("log-collapse").tap();
      await expect(page.getByTestId("log-panel")).toHaveCount(0);
    });
  });

test.describe("iPad portrait: the top bar keeps only what a turn needs (Paul, Dec 13)", () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });

  test("the prompt and phase show; the rest is behind Menu, which opens over the board", async ({
    page,
  }) => {
    await loadFixture(page, "hand-five");
    const bar = page.getByTestId("left-column");
    await expect(bar.getByTestId("prompt")).toBeVisible();
    await expect(bar.getByTestId("phase-tracker")).toBeVisible();
    await expect(page.getByTestId("settings")).toBeHidden();
    const before = await boardWidth(page);
    await page.getByTestId("bar-menu").tap();
    await expect(page.getByTestId("settings")).toBeVisible();
    expect(await boardWidth(page)).toBe(before);
    await page.getByTestId("bar-menu").tap();
    await expect(page.getByTestId("settings")).toBeHidden();
  });
});
