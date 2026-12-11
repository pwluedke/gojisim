import { expect, test } from "@playwright/test";

// #624 PR 2: the tutorial page opens on its deck pick (the scripts themselves come in PR 3, and
// a spec that plays each one to the win in PR 5).
test("#624: /tutorial opens on Learn to play, with the way back to the menu", async ({
  page,
}) => {
  await page.goto("/tutorial");
  const pick = page.getByTestId("tutorial-pick");
  await expect(pick).toBeVisible();
  await expect(
    pick.getByRole("heading", { name: "Learn to play" }),
  ).toBeVisible();
  await expect(
    pick.getByRole("link", { name: "Back to the menu" }),
  ).toHaveAttribute("href", "/");
});

// #624 PR 4: Learn to play on the menu for everyone, and a one-time offer per account.
test("#624: the menu's Learn to play button opens the tutorial", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("tutorial-offer")).toHaveCount(0);
  await page.getByTestId("menu-tutorial").click();
  await expect(page).toHaveURL(/\/tutorial$/);
  await expect(page.getByTestId("tutorial-pick")).toBeVisible();
});

test("#624: a signed-in account is offered the tutorial once; Not now marks it shown, for the account", async ({
  page,
}) => {
  // The dev server has no account settings: stand in for the account's copy (#152).
  let stored: Record<string, unknown> | null = null;
  await page.route("/api/me/settings", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as {
        settings: Record<string, unknown>;
        updatedAt: string;
      };
      stored = body.settings;
      await route.fulfill({ json: body });
      return;
    }
    await route.fulfill({
      json: {
        settings: stored,
        updatedAt: stored ? "2026-12-11T00:00:00Z" : null,
      },
    });
  });
  await page.goto("/auth/dev?next=/");
  await expect(page.getByTestId("player-name").first()).toHaveText(
    "Dev Tester",
  );
  const offer = page.getByTestId("tutorial-offer");
  await expect(offer).toBeVisible();
  await expect(offer.getByTestId("tutorial-offer-yes")).toHaveAttribute(
    "href",
    "/tutorial",
  );
  await offer.getByTestId("tutorial-offer-no").click();
  await expect(offer).toHaveCount(0);
  // The answer reaches the account (the settings sync waits a moment)...
  await expect.poll(() => stored?.["tutorialOffered"]).toBe(true);
  // ...so a browser that never saw the offer isn't asked again.
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("menu-tutorial")).toBeVisible();
  await expect(page.getByTestId("tutorial-offer")).toHaveCount(0);
});
