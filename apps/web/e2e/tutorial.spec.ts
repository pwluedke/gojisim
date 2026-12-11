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
