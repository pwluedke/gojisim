import { expect, type Locator, type Page, test } from "@playwright/test";
import { loadFixture } from "./helpers";

/*
 * #780 (Paul, Dec 22): a raised hand card goes back down. A click (or tap) anywhere puts a selected
 * hand card back in the hand, the card itself included; a click that uses the card (a lit place it
 * can go, or its action menu) still takes that action. The `hand-five` fixture has P1 with every
 * hand action. On desktop and on the iPad layout (touch, decision for #298).
 */

async function settings(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "gojisim.settings",
      JSON.stringify({ animation: "off" }),
    );
  });
}

const lifted = async (card: Locator) =>
  (await card.getByTestId("hand-lift").boundingBox())?.height ?? 0;
const litCard = (page: Page) =>
  page.locator('[data-testid="hand-card"][data-hand-lit="true"]').first();

for (const [name, size, touch] of [
  ["desktop", { width: 1440, height: 900 }, false],
  ["iPad landscape", { width: 1024, height: 768 }, true],
  ["iPad portrait", { width: 768, height: 1024 }, true],
] as const)
  test.describe(`#780 ${name}`, () => {
    test.use({ viewport: size, hasTouch: touch });

    // A tap on a touch screen, a click otherwise.
    const press = (l: Locator, options: { force?: boolean } = {}) =>
      touch
        ? l.tap({ position: { x: 10, y: 10 }, ...options })
        : l.click({ position: { x: 10, y: 10 }, ...options });

    test("click a hand card: raised; click it again: back in the hand", async ({
      page,
    }) => {
      await settings(page);
      await loadFixture(page, "hand-five");
      const card = litCard(page);
      const rest = (await card.boundingBox())?.height ?? 0;
      await press(card);
      await expect(card).toHaveAttribute("data-selected", "true");
      await expect.poll(() => lifted(card)).toBeGreaterThan(rest + 1);
      await press(card);
      await expect(card).not.toHaveAttribute("data-selected", "true");
      await expect(page.locator("[data-lit]")).toHaveCount(0);
      // A mouse still over the card keeps it up while it's hovered (desktop); off it, it's down.
      if (!touch) await page.mouse.move(5, 5);
      await expect.poll(() => lifted(card)).toBeCloseTo(rest, 0);
    });

    test("a click anywhere else puts the raised card back in the hand", async ({
      page,
    }) => {
      await settings(page);
      await loadFixture(page, "hand-five");
      const card = litCard(page);
      const rest = (await card.boundingBox())?.height ?? 0;
      await press(card);
      await expect(card).toHaveAttribute("data-selected", "true");
      // The opponent's hand: nothing a hand card can use.
      await press(page.getByTestId("opponent-hand"));
      await expect(card).not.toHaveAttribute("data-selected", "true");
      await expect(page.locator("[data-lit]")).toHaveCount(0);
      await expect.poll(() => lifted(card)).toBeCloseTo(rest, 0);
    });

    test("a click that uses the card still plays it: a lit zone, even one under the raised card", async ({
      page,
    }) => {
      await settings(page);
      await loadFixture(page, "hand-five");
      const card = litCard(page);
      const cardId = await card
        .getByTestId("card")
        .getAttribute("data-card-id");
      await press(card);
      const zone = page.locator('[data-lit][data-target^="zone:"]').first();
      const target = await zone.getAttribute("data-target");
      await press(zone, { force: true });
      await expect(
        page
          .getByTestId(`zone-P1-${target?.slice(5)}`)
          .locator(`[data-card-id="${cardId}"]`),
      ).toHaveCount(1);
    });

    test("a click in the card's action menu takes that action", async ({
      page,
    }) => {
      await settings(page);
      // manda-cost (Paul, Nov 11): Manda's zone offers two plays, so it opens "Which one?".
      await loadFixture(page, "manda-cost");
      const count = page.getByTestId("your-hand-count");
      const before = Number(await count.textContent());
      const cards = page.getByTestId("hand-card");
      let opened = false;
      for (let i = 0; i < (await cards.count()) && !opened; i++) {
        await cards.nth(i).hover();
        const id = await page
          .getByTestId("card-preview")
          .getAttribute("data-card-id", { timeout: 2_000 })
          .catch(() => null);
        if (id !== "770" && id !== "771") continue;
        await press(cards.nth(i));
        await press(page.locator('[data-lit][data-target^="zone:"]').first(), {
          force: true,
        });
        opened = (await page.getByTestId("action-menu").count()) > 0;
      }
      expect(opened).toBe(true);
      await press(page.getByTestId("action-menu-item").first());
      await expect(page.getByTestId("action-menu")).toHaveCount(0);
      await expect(count).toHaveText(String(before - 1));
    });
  });
