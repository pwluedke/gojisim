import { expect, type Page, test } from "@playwright/test";
import { passTurn, startGame } from "./helpers";

test.use({ viewport: { width: 1440, height: 900 } });

/** The areas of one mat row (0 = top of that mat on screen), left to right on screen. */
async function matRow(page: Page, side: "opp" | "you", row: number) {
  const cells = page.getByTestId(`mat-${side}`).getByTestId("mat-cell");
  const items: { area: string; x: number }[] = [];
  for (let i = 0; i < (await cells.count()); i++) {
    const cell = cells.nth(i);
    const top = Number(await cell.getAttribute("data-row"));
    const rows = Number(await cell.getAttribute("data-rows"));
    if (row < top || row >= top + rows) continue;
    items.push({
      area: (await cell.getAttribute("data-area")) ?? "",
      x: (await cell.boundingBox())?.x ?? 0,
    });
  }
  return items.sort((a, b) => a.x - b.x).map((item) => item.area);
}

async function startFromMenu(page: Page, entry: "menu-play-bot") {
  await page.goto("/");
  await page.getByTestId(entry).click();
  await page.getByTestId("seed-input").fill("20261022");
  await startGame(page);
  await expect(page.getByTestId("board")).toBeVisible();
}

test("the / menu reaches Play vs bot and Debug (no hotseat, M5h)", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("menu-play-bot").click();
  await expect(
    page.getByRole("heading", { name: "Play vs bot" }),
  ).toBeVisible();
  await expect(page.getByTestId("seat-P1")).toHaveValue("human");
  // P2 is a bot by default (#664: Human is the Goldfish choice).
  await expect(page.getByTestId("seat-P2")).toHaveValue("bot");
  await expect(page.getByTestId("difficulty-value-P2")).toHaveText(
    "55 (Medium)",
  );

  await page.goto("/");
  await expect(page.getByTestId("menu-hotseat")).toHaveCount(0);

  await page.goto("/");
  await page.getByTestId("menu-debug").click();
  await expect(page.getByTestId("debug-banner")).toBeVisible();
});

test("Play vs bot: both mats copy the official playmat, the opponent's rotated 180°", async ({
  page,
}) => {
  await startFromMenu(page, "menu-play-bot");
  // The opponent's mat, from the top of the screen.
  expect(await matRow(page, "opp", 0)).toEqual([
    "discard",
    "Z5",
    "Z4",
    "Z3",
    "Z2",
    "Z1",
    "monsterDeck",
  ]);
  // #292: Strategy 1, the Rage zone and Z8 span the strip and row 1, at one card's height.
  expect(await matRow(page, "opp", 1)).toEqual([
    "deck",
    "Z6",
    "Z7",
    "Z8",
    "rage",
    "Strategy 1",
    "Strategy 2",
  ]);
  // #292: the counter power badge sits in the row nearest the center line, right of center.
  expect(await matRow(page, "opp", 2)).toEqual([
    "counter",
    "Z8",
    "rage",
    "Strategy 1",
  ]);
  // Your mat, from the center line down.
  expect(await matRow(page, "you", 0)).toEqual([
    "Strategy 1",
    "rage",
    "Z8",
    "counter",
  ]);
  expect(await matRow(page, "you", 1)).toEqual([
    "Strategy 1",
    "Strategy 2",
    "rage",
    "Z8",
    "Z7",
    "Z6",
    "deck",
  ]);
  expect(await matRow(page, "you", 2)).toEqual([
    "monsterDeck",
    "Z1",
    "Z2",
    "Z3",
    "Z4",
    "Z5",
    "discard",
  ]);
  const box = async (id: string) => {
    const b = await page.getByTestId(id).boundingBox();
    if (!b) throw new Error(`no box for ${id}`);
    return b;
  };
  const col = async (id: string) => {
    const b = await box(id);
    return [Math.round(b.x), Math.round(b.width)];
  };
  // The two zone 8s face each other across the center line, in column 3.
  expect(await col("zone-P2-8")).toEqual(await col("zone-P1-8"));
  expect((await box("zone-P2-8")).y).toBeLessThan((await box("zone-P1-8")).y);
  // Same column (4.4.5.4): your Z1 sits under their Z5 and Z6 (column 1).
  expect(await col("zone-P2-5")).toEqual(await col("zone-P1-1"));
  expect(await col("zone-P2-6")).toEqual(await col("zone-P1-1"));
  expect(await col("zone-P2-3")).toEqual(await col("zone-P1-3"));
  // #292 (Paul, Nov 13): as on the official playmat, the Rage zone sits beside the two strategy
  // zones, as tall as both, and about 1.7 cards wide.
  const rage = await box("rage-zone-P1");
  const z8 = await box("zone-P1-8");
  const s1 = await box("strategy-P1-1");
  const s2 = await box("strategy-P1-2");
  expect(rage.width).toBeGreaterThan(z8.width * 1.5);
  expect(rage.width).toBeLessThan(z8.width * 2);
  expect(Math.abs(rage.y - s1.y)).toBeLessThan(2);
  expect(Math.abs(rage.y + rage.height - (s2.y + s2.height))).toBeLessThan(2);
  // Deck, discard pile and monster deck are mat cells with their counts.
  await expect(page.getByTestId("deck-count-P1")).toHaveText(/^\d+$/);
  await expect(page.getByTestId("discard-count-P1")).toHaveText("0");
  await expect(page.getByTestId("monster-deck-count-P2")).toHaveText(/^\d+$/);
  // The bottom side is the human's, and the board fits the window.
  await expect(page.getByTestId("board")).toHaveAttribute("data-bottom", "P1");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= window.innerHeight,
    ),
  ).toBe(true);
});

test("the opponent's hand shows as card backs: as many as its count, or one back with the count when the row would reach the mat", async ({
  page,
}) => {
  await startFromMenu(page, "menu-play-bot");
  const hand = page.getByTestId("opponent-hand");
  // The bot may still be drawing: read the count and the backs together until they agree.
  await expect
    .poll(async () => {
      const count = Number(
        await page.getByTestId("opponent-hand-count").textContent(),
      );
      const backs = await page.getByTestId("opponent-card-back").count();
      const row = (await hand.getAttribute("data-mode")) === "row";
      return count > 0 && backs === (row ? count : 1);
    })
    .toBe(true);
  await expect(
    page.getByTestId("opponent-hand").getByTestId("card"),
  ).toHaveCount(0);
});

test("an old hotseat link opens Play vs bot; the board stays on the human's side after Pass", async ({
  page,
}) => {
  await page.goto("/play?mode=hotseat");
  await expect(
    page.getByRole("heading", { name: "Play vs bot" }),
  ).toBeVisible();
  await page.getByTestId("seed-input").fill("20261022");
  await startGame(page);
  const board = page.getByTestId("board");
  await expect(board).toHaveAttribute("data-bottom", "P1");
  await expect(page.getByTestId("pass")).toBeVisible({ timeout: 30_000 });
  await passTurn(page);
  await expect(board).toHaveAttribute("data-bottom", "P1");
  await expect(page.getByTestId("privacy-cover")).toHaveCount(0);
});

test("bot vs bot on /play plays by itself, and Pause stops it", async ({
  page,
}) => {
  await page.goto("/play?mode=bot");
  await page.getByTestId("seat-P1").selectOption("bot");
  await page.getByTestId("preset-P1-easy").click();
  await page.getByTestId("preset-P2-easy").click();
  await page.getByTestId("seed-input").fill("20261022");
  await startGame(page);
  await expect
    .poll(async () => Number(await page.getByTestId("turn").textContent()), {
      timeout: 60_000,
    })
    .toBeGreaterThanOrEqual(3);
  await page.getByTestId("bot-pause").click();
  await expect(page.getByTestId("bot-thinking")).toContainText("Paused");
  const turn = await page.getByTestId("turn").textContent();
  const step = await page.getByTestId("phase-tracker").textContent();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("turn")).toHaveText(turn ?? "");
  await expect(page.getByTestId("phase-tracker")).toHaveText(step ?? "");
  await page.getByTestId("bot-play").click();
  await expect(page.getByTestId("bot-pause")).toBeVisible();
});
