import { expect, test } from "@playwright/test";
import { testSite, vsBot } from "./helpers";

/*
 * #478 (gap 2; Paul, Nov 18): "Show bot thinking", testers only. A Test settings switch (off by
 * default) shows the bot's latest decision in the left column: the move, its Why, the moves it
 * weighed and the rules that fired.
 */

test.use({ viewport: { width: 1440, height: 900 } });

test("with the Test Site, Show bot thinking (off by default) shows the bot's latest decision", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await vsBot(page, 478);
  await expect(page.getByTestId("bot-thinking-panel")).toHaveCount(0);
  const panel = await testSite(page);
  await panel.getByTestId("test-settings").click();
  const box = panel.getByTestId("setting-show-bot-thinking");
  await expect(box).not.toBeChecked();
  await box.check();
  const thinking = page.getByTestId("bot-thinking-panel");
  await expect(thinking.getByTestId("bot-thinking-empty")).toBeVisible();
  // Pass the turn; the bot's decisions on its turn fill the panel.
  await page.getByTestId("pass").click();
  await page.getByTestId("confirm-yes").click();
  await expect(thinking.getByTestId("bot-thinking-pick")).toContainText(
    "the bot played",
    { timeout: 60_000 },
  );
  await expect(thinking.getByTestId("bot-thinking-why")).toBeVisible();
});

test("without the Test Site there is no Show bot thinking switch and no panel", async ({
  page,
}) => {
  await page.route("/api/config", (route) =>
    route.fulfill({ json: { testSite: false } }),
  );
  // Even a saved "on" setting shows nothing.
  await page.addInitScript(() => {
    try {
      const key = "gojisim.settings";
      const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
      localStorage.setItem(
        key,
        JSON.stringify({ ...saved, showBotThinking: true }),
      );
    } catch {
      // No storage: the default (off) applies.
    }
  });
  await vsBot(page, 478);
  await expect(page.getByTestId("test-site")).toHaveCount(0);
  await expect(page.getByTestId("setting-show-bot-thinking")).toHaveCount(0);
  await page.getByTestId("pass").click();
  await page.getByTestId("confirm-yes").click();
  await expect(page.getByTestId("pass")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("bot-thinking-panel")).toHaveCount(0);
});
