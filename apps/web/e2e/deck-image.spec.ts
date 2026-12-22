import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { importInDeckbuilder } from "./helpers";

test.use({ viewport: { width: 1440, height: 900 } });

/** #759: a deck downloads as a picture, from the deck builder and from My decks. */

// A made-up deck, one main deck card short (so not legal): any deck can be exported.
const list = readFileSync(
  new URL(
    "../../../packages/cards/data/decks/esd01-starter.txt",
    import.meta.url,
  ),
  "utf8",
);
const short = list.replace(/^4 (ESD01-\d+)$/m, "3 $1");
const plainCard = readFileSync(
  new URL("./fixtures/plain-card.webp", import.meta.url),
);

async function save(page: Page, button: Locator) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button.click(),
  ]);
  return {
    name: download.suggestedFilename(),
    bytes: readFileSync(await download.path()),
  };
}

function expectPng(bytes: Buffer) {
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  // IHDR: width, then height.
  expect(bytes.readUInt32BE(16)).toBe(1600);
  expect(bytes.readUInt32BE(20)).toBeGreaterThan(900);
}
const expectJpg = (bytes: Buffer) => {
  expect(bytes.subarray(0, 3).toString("hex")).toBe("ffd8ff");
  expect(bytes.length).toBeGreaterThan(10_000);
};

test("the deck builder exports a PNG, or a JPG; an empty deck has nothing to export", async ({
  page,
}) => {
  const asked = new Set<string>();
  await page.route(/\/cards\/\d+-full\.webp$/, (route) => {
    asked.add(route.request().url());
    return route.fulfill({ contentType: "image/webp", body: plainCard });
  });
  await page.goto("/decks");
  const button = page.getByTestId("db-export-image");
  await expect(button).toBeDisabled();
  await importInDeckbuilder(page, list, "Made Up");
  await page.getByTestId("db-my-decks").click();
  await page
    .locator('[data-testid="db-deck"][data-deck-name="Made Up"]')
    .getByTestId("db-load")
    .click();
  asked.clear();
  const png = await save(page, button);
  expect(png.name).toBe("Made Up.png");
  expectPng(png.bytes);
  // The pictures come from the app's own card images.
  expect(asked.size).toBeGreaterThan(4);
  await page.getByTestId("db-image-format").selectOption("jpg");
  const jpg = await save(page, button);
  expect(jpg.name).toBe("Made Up.jpg");
  expectJpg(jpg.bytes);
});

test("My decks exports a deck that isn't legal, also when the card images are missing", async ({
  page,
}) => {
  await page.route(/\/cards\/\d+-full\.webp$/, (route) => route.abort());
  await importInDeckbuilder(page, short, "Short One");
  await page.getByTestId("db-my-decks").click();
  const row = page.locator(
    '[data-testid="db-deck"][data-deck-name="Short One"]',
  );
  await expect(row).toContainText("Not legal");
  await row.getByTestId("db-deck-menu").click();
  const png = await save(page, page.getByTestId("db-export-png"));
  expect(png.name).toBe("Short One.png");
  expectPng(png.bytes);
  await expect(page.getByTestId("db-decks-note")).toHaveText(
    "Saved Short One.png.",
  );
  await row.getByTestId("db-deck-menu").click();
  const jpg = await save(page, page.getByTestId("db-export-jpg"));
  expect(jpg.name).toBe("Short One.jpg");
  expectJpg(jpg.bytes);
});
