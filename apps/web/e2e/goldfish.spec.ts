import { expect, type Page, test } from "@playwright/test";
import { fixture, loadFixture, passTurn, testSite } from "./helpers";

/*
 * #664 (Paul, Dec 14): Goldfish mode, a Human in P2's seat, so one person plays both sides on one
 * device (Hotseat back as a seat choice). Both hands are open, the board turns to whoever
 * decides, the log says P1 and P2, there's no Bad Bot!, and the record is left out of statistics.
 */

test.use({ viewport: { width: 1440, height: 900 } });

async function startGoldfish(page: Page) {
  await page.goto("/play?mode=bot");
  await expect(page.getByTestId("seat-P2")).toHaveValue("bot");
  await page.getByTestId("seat-P2").selectOption("human");
  await page.getByTestId("seed-input").fill("664");
  await page.getByTestId("start-game").click();
  await page.getByTestId("first-pick-card-0").click();
  await page.getByTestId("first-pick-continue").click();
  await expect(page.getByTestId("board")).toBeVisible();
}

test("Goldfish: one person plays both seats; the board turns to the player who decides, and both hands are open", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await startGoldfish(page);
  const board = page.getByTestId("board");
  const first = await board.getAttribute("data-bottom");
  expect(first === "P1" || first === "P2").toBe(true);
  // The other player's hand is face up, not card backs.
  await expect(
    page.getByTestId("opponent-hand").getByTestId("opponent-card-back"),
  ).toHaveCount(0);
  // The log names the seats, not "You" and "Bot".
  await expect(page.getByTestId("log-panel")).not.toContainText("Bot (");
  // The first player passes; the board turns to the other one, who plays on.
  await passTurn(page);
  const second = first === "P1" ? "P2" : "P1";
  await expect(board).toHaveAttribute("data-bottom", second);
  await expect(page.getByTestId("pass")).toBeVisible();
  await passTurn(page);
  await expect(board).toHaveAttribute("data-bottom", first ?? "P1");
});

test("Goldfish: no Bad Bot! or Good Bot! (there's no bot); Report bug stays", async ({
  page,
}) => {
  await startGoldfish(page);
  const panel = await testSite(page);
  await expect(panel.getByTestId("bad-bot")).toHaveCount(0);
  await expect(panel.getByTestId("good-bot")).toHaveCount(0);
  await expect(panel.getByTestId("report-bug")).toBeVisible();
});

test("Goldfish is Casual only: a Tournament game can't put a Human in P2, and switching puts the bot back", async ({
  page,
}) => {
  await page.goto("/play?mode=bot");
  await page.getByTestId("seat-P2").selectOption("human");
  await page.getByTestId("match-mode-tournament").check();
  await expect(page.getByTestId("seat-P2")).toHaveValue("bot");
  await expect(page.getByTestId("seat-P2-human")).toBeDisabled();
});

test("a record with two human seats loads in /play (it said to open /debug before)", async ({
  page,
}) => {
  const seats = fixture("hand-five")["seats"] as Record<string, unknown>;
  await loadFixture(page, "hand-five", {
    seats: { ...seats, P1: { kind: "human" }, P2: { kind: "human" } },
  });
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(
    page.getByTestId("opponent-hand").getByTestId("opponent-card-back"),
  ).toHaveCount(0);
});

test("Paul (Dec 14): the cover switch (off by default) hides the other hand and shows a pass screen when the player changes", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await startGoldfish(page);
  await page.getByTestId("settings").click();
  const cover = page.getByTestId("setting-goldfish-cover");
  await expect(cover).not.toBeChecked();
  await cover.check();
  // Covered: the other player's hand is card backs.
  await expect(
    page.getByTestId("opponent-hand").getByTestId("opponent-card-back").first(),
  ).toBeVisible();
  const first = await page.getByTestId("board").getAttribute("data-bottom");
  const second = first === "P1" ? "P2" : "P1";
  await passTurn(page);
  const screen = page.getByTestId("goldfish-cover");
  await expect(screen).toContainText(`Pass the device to ${second}`);
  await page.getByTestId("goldfish-cover-ok").click();
  await expect(screen).toHaveCount(0);
  await expect(page.getByTestId("board")).toHaveAttribute(
    "data-bottom",
    second,
  );
});

test("#768: at a Goldfish game's end, Download game log saves the log and Return to Home goes to the main page", async ({
  page,
}) => {
  await startGoldfish(page);
  await page.getByTestId("concede").click();
  await page.getByTestId("confirm-yes").click();
  await expect(page.getByTestId("game-over-modal")).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("download-log").click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^gojisim-\d{4}-\d{2}-\d{2}-[a-z0-9-]+-vs-[a-z0-9-]+\.txt$/,
  );
  const { readFileSync } = await import("node:fs");
  const rows = readFileSync(await download.path(), "utf8")
    .trimEnd()
    .split("\n");
  expect(rows[0]).toMatch(/^GojiSim game log, /);
  // Goldfish names the seats P1 and P2.
  expect(rows[rows.length - 1]).toMatch(/^P[12] wins \(.+\)$/);
  await page.getByTestId("return-home").click();
  await expect(page).toHaveURL(/\/$/);
});
