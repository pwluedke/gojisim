import { expect, type Page, test } from "@playwright/test";

/*
 * #624 PR 5: each tutorial script played to the win through the screen, the way a player would:
 * the coach's step, then its one allowed move (a choice's option or Yes / No, a lit zone, Pass, or a playable
 * card onto its lit place). The bot's steps play themselves.
 */

/** Makes the current player step's move. */
async function playerMove(page: Page): Promise<void> {
  const option = page.getByTestId("choice-option").filter({ visible: true });
  if (await option.count()) {
    for (const o of await option.all())
      if (await o.isEnabled()) {
        await o.click({ timeout: 5000 });
        return;
      }
  }
  // A yes / no choice: only the scripted answer is offered.
  for (const id of ["choice-yes", "choice-no"]) {
    const button = page.getByTestId(id).filter({ visible: true });
    if (await button.count()) {
      await button.click({ timeout: 5000 });
      return;
    }
  }
  const zone = page.locator("[data-zone-choice]").filter({ visible: true });
  if (await zone.count()) {
    await zone.first().click({ timeout: 5000 });
    return;
  }
  const pass = page.getByTestId("pass");
  if ((await pass.count()) && (await pass.isEnabled())) {
    await pass.click({ timeout: 5000 });
    const yes = page.getByTestId("confirm-yes");
    if (await yes.isVisible().catch(() => false)) await yes.click();
    return;
  }
  await page
    .getByTestId("hand-card")
    .and(page.locator('[data-playable="true"]'))
    .first()
    .click({ timeout: 5000 });
  await page.locator('[data-lit="true"]').first().click({ timeout: 5000 });
  const menu = page.getByTestId("action-menu-item");
  if (await menu.count()) await menu.first().click();
  const yes = page.getByTestId("confirm-yes");
  if (await yes.isVisible().catch(() => false)) await yes.click();
}

for (const id of ["esd01", "esd02"])
  test(`#624: the ${id} tutorial plays from setup to the win`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.goto("/tutorial");
    await page.getByTestId(`tutorial-start-${id}`).click();
    const text = page.getByTestId("tutorial-text");
    const done = page.getByTestId("tutorial-done");
    for (let moves = 0; ; moves++) {
      expect(moves, "more player moves than any script has").toBeLessThan(60);
      // The bot's moves play first, 1.1 s each: ESD01 has a run of 12 (13 s and more on CI).
      await expect(text.or(done)).toBeVisible({ timeout: 60_000 });
      if (await done.isVisible()) break;
      const before = await text.textContent();
      await playerMove(page);
      // The step moves on: new coach text, the bot's turn, or the win.
      await expect
        .poll(
          async () =>
            (await done.isVisible()) ||
            !(await text.isVisible()) ||
            (await text.textContent()) !== before,
          { timeout: 10_000 },
        )
        .toBe(true);
    }
    await expect(done).toContainText("You won!");
  });
