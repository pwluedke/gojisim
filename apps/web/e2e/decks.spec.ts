import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

/**
 * The Deckbuilder (#157): the card grid, search and filters (kept in the URL), the preview on
 * hover, the art choice, and the header's Import and My decks.
 */
const count = async (page: import("@playwright/test").Page) =>
  Number(
    ((await page.getByTestId("db-count").textContent()) ?? "").split(" ")[0],
  );

test("#157: search and filters narrow the grid, combine, live in the URL, and Clear resets them", async ({
  page,
}) => {
  await page.goto("/decks");
  await expect(page.getByTestId("db-card").first()).toBeVisible();
  const all = await count(page);
  expect(all).toBeGreaterThan(300);
  // Only the visible rows are drawn.
  expect(await page.getByTestId("db-card").count()).toBeLessThan(all);

  await page.getByTestId("db-search").fill("destoroyah");
  await expect.poll(() => count(page)).toBeLessThan(all);
  const searched = await count(page);
  expect(searched).toBeGreaterThan(0);
  await page.getByTestId("db-type-Monster").check();
  await expect.poll(() => count(page)).toBeLessThan(searched);
  await expect(page).toHaveURL(/\/decks\?q=destoroyah&type=Monster$/);

  // The URL restores the view.
  const filtered = await count(page);
  await page.reload();
  await expect(page.getByTestId("db-search")).toHaveValue("destoroyah");
  await expect(page.getByTestId("db-type-Monster")).toBeChecked();
  await expect.poll(() => count(page)).toBe(filtered);

  await page.getByTestId("db-clear").click();
  await expect.poll(() => count(page)).toBe(all);
  await expect(page).toHaveURL(/\/decks$/);

  await page.getByTestId("db-set-ESD01").check();
  await page.getByTestId("db-rank-min").fill("2");
  await page.getByTestId("db-rank-max").fill("3");
  await expect.poll(() => count(page)).toBeLessThan(all);
  for (const n of await page
    .getByTestId("db-card")
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-card-number"))))
    expect(n).toMatch(/^ESD01-/);
});

test("#452: Sort by rank lines the grid up by rank and lives in the URL", async ({
  page,
}) => {
  const ranks = new Map(
    (
      JSON.parse(
        readFileSync(
          new URL("../../../packages/cards/data/cards.json", import.meta.url),
          "utf8",
        ),
      ) as { cardNumber: string; rank: number | null }[]
    ).map((c) => [c.cardNumber, c.rank]),
  );
  const shownRanks = async () =>
    (
      await page
        .getByTestId("db-card")
        .evaluateAll((els) =>
          els.map((e) => e.getAttribute("data-card-number") ?? ""),
        )
    ).map((n) => ranks.get(n) ?? 99);
  await page.goto("/decks");
  await expect(page.getByTestId("db-card").first()).toBeVisible();
  const all = await count(page);
  await page.getByTestId("db-sort").selectOption("rank");
  await expect(page).toHaveURL(/sort=rank/);
  // Rank 1 is the lowest a deck card has.
  await expect.poll(async () => (await shownRanks())[0]).toBe(1);
  const first = await shownRanks();
  expect(first).toEqual([...first].sort((a, b) => a - b));
  expect(await count(page)).toBe(all);
  // The URL restores it; the rank range still filters.
  await page.reload();
  await expect(page.getByTestId("db-sort")).toHaveValue("rank");
  await page.getByTestId("db-rank-min").fill("3");
  await expect.poll(async () => (await shownRanks())[0]).toBe(3);
});

test("#158: the Movie filter narrows the grid and lives in the URL", async ({
  page,
}) => {
  await page.goto("/decks");
  await expect(page.getByTestId("db-card").first()).toBeVisible();
  const all = await count(page);
  await page.getByTestId("db-movie").fill("Godzilla (1954)");
  await expect.poll(() => count(page)).toBeLessThan(all);
  expect(await count(page)).toBeGreaterThan(0);
  await expect(page).toHaveURL(/movie=Godzilla\+%281954%29/);
});

test("#518: the Trait filter takes several traits, comma separated, and shows only cards with all of them; it lives in the URL", async ({
  page,
}) => {
  await page.goto("/decks");
  await expect(page.getByTestId("db-card").first()).toBeVisible();
  await page.getByTestId("db-trait").fill("Final Wars");
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  const one = await count(page);
  await page.getByTestId("db-trait").fill("final wars, weapon");
  await expect.poll(() => count(page)).toBeLessThan(one);
  const both = await count(page);
  expect(both).toBeGreaterThan(0);
  await expect(page).toHaveURL(/trait=final\+wars%2C\+weapon/);
  // The shared link opens with the same cards.
  await page.goto(page.url());
  await expect(page.getByTestId("db-trait")).toHaveValue("final wars, weapon");
  await expect.poll(() => count(page)).toBe(both);
});

test("#447: the Invasion filter (1-step, 2-step) splits the grid and lives in the URL; #450: every card but the [overlord] monsters has an icon", async ({
  page,
}) => {
  await page.goto("/decks");
  await expect(page.getByTestId("db-card").first()).toBeVisible();
  const all = await count(page);
  const of = async (value: string) => {
    await page.getByTestId("db-invasion").selectOption(value);
    await expect.poll(() => count(page)).toBeLessThan(all);
    return count(page);
  };
  const two = await of("2");
  expect(two).toBeGreaterThan(0);
  await expect(page).toHaveURL(/invasion=2/);
  // The URL restores it.
  await page.reload();
  await expect(page.getByTestId("db-invasion")).toHaveValue("2");
  await expect.poll(() => count(page)).toBe(two);
  const one = await of("1");
  // Every card but the 2 [overlord] monsters (EBP05-005, EBP05-019), printed without an
  // invasion icon; Set 5 is listed by default since Dec 18.
  expect(one + two).toBe(all - 2);
  await expect(
    page.getByTestId("db-invasion").locator("option[value=none]"),
  ).toHaveCount(0);
  await page.getByTestId("db-invasion").selectOption("");
  await expect.poll(() => count(page)).toBe(all);
  await expect(page).toHaveURL(/\/decks$/);
});

test("#157: hovering a card shows it in full; #165: the card detail has the art choice", async ({
  page,
}) => {
  await page.goto("/decks?q=godzilla");
  const first = page.getByTestId("db-card").first();
  await first.hover();
  const preview = page.getByTestId("db-preview");
  await expect(preview).toBeVisible();
  await expect(preview.locator("h2")).toHaveText(
    (await first.locator("img").getAttribute("alt")) ?? "",
  );
  // Godzilla (1954), EBP01-003, has a parallel print.
  const withArt = page.locator(
    '[data-testid="db-card"][data-card-number="EBP01-003"]',
  );
  await withArt.getByTestId("db-card-image").click();
  const index = page.getByTestId("db-card-panel").getByTestId("db-art-index");
  await expect(index).toHaveText(/^Art 1\/\d+ · EBP01-003$/);
  const before = await withArt.locator("img").getAttribute("src");
  await page
    .getByTestId("db-card-panel")
    .getByRole("button", { name: "Next art" })
    .click();
  await expect(index).toHaveText(/^Art 2\/\d+/);
  // The grid shows the chosen print too.
  expect(await withArt.locator("img").getAttribute("src")).not.toBe(before);
});

test("#157: the header opens Import and My decks (starters, your decks, Export all, Import backup)", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("menu-decks").click();
  await expect(page).toHaveURL(/\/decks$/);
  await page.getByTestId("db-import").click();
  await expect(page.getByTestId("import-text")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto("/decks");
  await page.getByTestId("db-my-decks").click();
  const win = page.getByTestId("db-decks-window");
  await expect(win.getByTestId("db-starter")).toHaveText([
    /^ESD01 - Godzilla Minus One/,
    /^ESD02 - Heisei Series Godzilla/,
    /^ESD03 - Godzilla Red/,
    /^ESD04 - Destoroyah Blue/,
    /^ESD05 - King Ghidorah Green/,
  ]);
  await expect(win.getByTestId("db-export-all")).toBeDisabled();
  await expect(win.getByTestId("db-import-backup")).toBeVisible();
  await win.getByTestId("db-decks-close").click();
  await expect(win).toHaveCount(0);
});

test("#404: the hover preview opens on the side away from the card, so its + button stays in view and adds a copy", async ({
  page,
}) => {
  await page.goto("/decks");
  const cards = page.getByTestId("db-card");
  await expect(cards.first()).toBeVisible();
  // The first row: its leftmost and rightmost cards (the same top).
  const boxes = await cards.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y };
    }),
  );
  const top = Math.min(...boxes.map((b) => b.y));
  const row = boxes
    .map((b, i) => ({ ...b, i }))
    .filter((b) => Math.abs(b.y - top) < 2)
    .sort((a, b) => a.x - b.x);
  expect(row.length).toBeGreaterThan(2);
  const overlaps = (
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number },
  ) =>
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height;
  for (const [at, side] of [
    [row.at(-1)!.i, "left"],
    [row[0]!.i, "right"],
  ] as const) {
    const card = cards.nth(at);
    await card.hover();
    const detail = page.getByTestId("db-detail");
    await expect(detail).toHaveAttribute("data-side", side);
    const plus = card.getByTestId("db-card-plus");
    const [d, p] = [await detail.boundingBox(), await plus.boundingBox()];
    if (!d || !p) throw new Error("no box");
    expect(overlaps(d, p)).toBe(false);
  }
  // The rightmost card's + adds a copy.
  const right = cards.nth(row.at(-1)!.i);
  await right.hover();
  await right.getByTestId("db-card-plus").click();
  await expect(right.getByTestId("db-card-copies")).toHaveText(/^1 \/ /);
});

test("Set 5 (EBP05) is listed by default (Paul, Dec 18); the URL shares a view with it on", async ({
  page,
}) => {
  const numbers = () =>
    page
      .getByTestId("db-card")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-card-number")));
  await page.goto("/decks");
  await expect(page.getByTestId("db-card").first()).toBeVisible();
  await expect(page.getByTestId("db-set-EBP05")).not.toBeChecked();
  // With no set ticked, a search finds a Set 5 card.
  await page.getByTestId("db-search").fill("crystal prison");
  await expect
    .poll(async () => (await numbers()).some((n) => n?.startsWith("EBP05-")))
    .toBe(true);
  await page.getByTestId("db-search").fill("");

  await page.getByTestId("db-set-EBP05").check();
  await expect(page).toHaveURL(/set=EBP05/);
  await expect
    .poll(async () => (await numbers()).every((n) => n?.startsWith("EBP05-")))
    .toBe(true);
  expect((await numbers()).length).toBeGreaterThan(0);

  // A shared link opens with Set 5 on.
  await page.goto("/decks?set=EBP05");
  await expect(page.getByTestId("db-set-EBP05")).toBeChecked();
  await expect(page.getByTestId("db-card").first()).toHaveAttribute(
    "data-card-number",
    /^EBP05-/,
  );
});
