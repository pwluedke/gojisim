import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/*
 * Dec 18 (Paul: "make sure every card works"): every Set 5 (EBP05) deck card opens in the deck
 * builder: its panel shows its name and asks for its own full image, with no console error. The
 * official images aren't in git (helpers.ts), so a plain WebP stands in for them here; the live
 * site's images were checked separately (HTTP 200, image/webp, all 75 Set 5 cards, both sizes).
 */
const plainCard = readFileSync(
  new URL("./fixtures/plain-card.webp", import.meta.url),
);
type CardRow = {
  id: number;
  set?: string;
  deckCardNumber: string;
  name: string;
  isParallel?: boolean;
  parentId?: number | null;
};
const cards = (
  JSON.parse(
    readFileSync(
      new URL("../../../packages/cards/data/cards.json", import.meta.url),
      "utf8",
    ),
  ) as CardRow[]
).filter((c) => c.set === "EBP05" && !c.isParallel && c.parentId == null);

test("every Set 5 card opens in the deck builder with its name and its own full image, and no console error", async ({
  page,
}) => {
  test.setTimeout(180_000);
  expect(cards).toHaveLength(67);
  const errors: string[] = [];
  // Console errors, and failed requests by URL (the e2e dev server has no API server, so
  // /api/me and /api/private-set always 404 here; their console lines are left out with them).
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource"))
      errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400 && !/\/api\/(me|private-set)$/.test(r.url()))
      errors.push(`${r.status()} ${r.url()}`);
  });
  await page.route(/\/cards\/\d+-(thumb|full)\.webp$/, (route) =>
    route.fulfill({ contentType: "image/webp", body: plainCard }),
  );
  await page.goto("/decks?set=EBP05");
  await expect(page.getByTestId("db-card").first()).toBeVisible();
  for (const card of cards) {
    await page.getByTestId("db-search").fill(card.deckCardNumber.toLowerCase());
    const cell = page.locator(
      `[data-testid="db-card"][data-card-number="${card.deckCardNumber}"]`,
    );
    await cell.getByTestId("db-card-image").click();
    const panel = page.getByTestId("db-card-panel");
    await expect(panel).toHaveAttribute(
      "data-card-number",
      card.deckCardNumber,
    );
    await expect(page.getByTestId("db-card-panel-name")).toHaveText(card.name);
    // Its own full image, loaded (a broken image has no natural width).
    const image = panel.locator(`img[src$="/cards/${card.id}-full.webp"]`);
    await expect(image).toHaveCount(1);
    await expect
      .poll(() =>
        image.evaluate((img) => (img as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
    await page.getByTestId("db-card-panel-close").click();
    await expect(panel).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
