import { type Browser, expect, type Page, test } from "@playwright/test";

/*
 * Play online (M9b): two browsers signed in as two players (the dev sign-in's `?as=`), on the dev
 * server's head to head rooms. Each player sees only their own board; the server checks every
 * move.
 */

test.use({ viewport: { width: 1440, height: 900 } });

async function signedIn(browser: Browser, name: string, next: string) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  await page.goto(
    `/auth/dev?as=${encodeURIComponent(name)}&next=${encodeURIComponent(next)}`,
  );
  return page;
}

/** Ann creates a game from the menu, Bo opens her link and joins; the picker picks card 1. */
async function startOnline(
  browser: Browser,
  mode: "casual" | "tournament" = "casual",
  /** #478 phase 4: Ann allows the Advisor; Bo agrees or not. */
  advisor?: { agree: boolean },
) {
  // Names of their own per test run: creating games is limited per player per minute.
  const run = Math.floor(Math.random() * 1e6);
  const names = { ann: `Ann ${run}`, bo: `Bo ${run}` };
  const ann = await signedIn(browser, names.ann, "/");
  await ann.getByTestId("menu-play-online").click();
  await expect(ann.getByTestId("online-deck")).toHaveValue("official:ESD01");
  await ann.getByTestId("online-mode").selectOption(mode);
  if (advisor) await ann.getByTestId("online-advisor").check();
  await ann.getByTestId("online-create").click();
  await expect(ann).toHaveURL(/\/online\/[0-9a-f-]{36}$/);
  const link = await ann.getByTestId("online-link").inputValue();
  expect(link).toBe(ann.url());

  const bo = await signedIn(browser, names.bo, new URL(link).pathname);
  await expect(bo.getByTestId("online-invited")).toHaveText(
    `${names.ann} invited you`,
  );
  await bo.getByTestId("online-deck").selectOption("official:ESD02");
  if (advisor?.agree) await bo.getByTestId("online-advisor-agree").check();
  await bo.getByTestId("online-join").click();

  // One of them picks First / Second; the other waits for it.
  const picker = await Promise.race([
    ann
      .getByTestId("online-pick-0")
      .waitFor()
      .then(() => ann),
    bo
      .getByTestId("online-pick-0")
      .waitFor()
      .then(() => bo),
  ]);
  const waiter = picker === ann ? bo : ann;
  await expect(waiter.getByTestId("online-other-picks")).toBeVisible();
  await picker.getByTestId("online-pick-1").click();
  await expect(ann.getByTestId("board")).toBeVisible();
  await expect(bo.getByTestId("board")).toBeVisible();
  return { ann, bo, names };
}

/**
 * The page whose player decides now (their Pass button shows), once both boards show the same
 * turn: right after a turn ends, the old turn player's board may not have caught up yet.
 */
async function decider(ann: Page, bo: Page): Promise<Page> {
  const turn = (page: Page) => page.getByTestId("turn").textContent();
  await expect
    .poll(async () => (await turn(ann)) === (await turn(bo)), {
      timeout: 30_000,
    })
    .toBe(true);
  const ready = async (page: Page) => {
    await expect(page.getByTestId("pass")).toBeVisible({ timeout: 30_000 });
    return page;
  };
  return Promise.any([ready(ann), ready(bo)]);
}

test("Play online: create, send the link, join, pick; each player sees their own board; a concede ends it for both", async ({
  browser,
}) => {
  const { ann, bo } = await startOnline(browser);
  // Each bottom mat is the player's own, and the other's name is on the board, not "Bot".
  const turnPlayer = await decider(ann, bo);
  const other = turnPlayer === ann ? bo : ann;
  await expect(other.getByTestId("pass")).toHaveCount(0);
  await expect(turnPlayer.getByTestId("prompt-step")).toBeVisible();

  // The turn player ends their main phase; the other player's board follows.
  const turn = Number(await other.getByTestId("turn").textContent());
  await turnPlayer.getByTestId("pass").click();
  await turnPlayer.getByTestId("confirm-yes").click();
  await expect
    .poll(async () => Number(await other.getByTestId("turn").textContent()), {
      timeout: 30_000,
    })
    .toBeGreaterThan(turn);

  // Either player may concede at any time (1.2.3).
  await bo.getByTestId("concede").click();
  await bo.getByTestId("confirm-yes").click();
  await expect(ann.getByTestId("game-over-line")).toHaveAttribute(
    "data-outcome",
    /^win/,
  );
  await expect(bo.getByTestId("game-over-line")).toHaveAttribute(
    "data-outcome",
    /^loss/,
  );
});

test("Play online: a refresh rejoins the same seat; the other player sees the wait, then the game goes on", async ({
  browser,
}) => {
  const { ann, bo, names } = await startOnline(browser);
  const turn = await bo.getByTestId("turn").textContent();
  await bo.reload();
  await expect(bo.getByTestId("board")).toBeVisible();
  await expect(bo.getByTestId("turn")).toHaveText(turn ?? "");
  await expect(ann.getByTestId("online-waiting")).toHaveCount(0);
  // Bo leaves: Ann sees she is waiting, with the claim locked until the claim time.
  await bo.context().close();
  await expect(ann.getByTestId("online-waiting")).toContainText(
    `Waiting for ${names.bo}`,
  );
  await expect(ann.getByTestId("online-claim")).toHaveCount(0);
});

test("Play online needs a signed-in player; a game link nobody made says so", async ({
  page,
  browser,
}) => {
  await page.goto("/online");
  await expect(page.getByTestId("online-sign-in")).toBeVisible();
  const ann = await signedIn(
    browser,
    "Ann",
    "/online/00000000-0000-4000-8000-000000000000",
  );
  await expect(ann.getByTestId("online-missing")).toBeVisible();
});

/**
 * Puts a hand card into the rage zone (a gain rage action), as `m5e.spec.ts` does: a monster
 * card in hand can (8.4.1). Without one, false. The hand may still be locked right after the turn
 * starts (a card animation), so each card waits to be clickable.
 */
async function tryGainRage(page: Page): Promise<boolean> {
  const cards = page.getByTestId("hand-card");
  for (let i = 0; i < (await cards.count()); i++) {
    await cards.nth(i).click();
    const dest = page.locator(`[data-lit][data-target^="rage"]`);
    if (await dest.count()) {
      await dest.first().click();
      return true;
    }
    await page.keyboard.press("Escape");
  }
  return false;
}

/**
 * The deciding player gains rage, passing turns until one holds a monster card (8.4.1). Returns
 * that player's page and the other's.
 */
async function gainRageSomewhere(ann: Page, bo: Page) {
  for (let i = 0; i < 8; i++) {
    const me = await decider(ann, bo);
    // The hand settles after the draw before its cards light their places.
    await me.waitForTimeout(500);
    if (await tryGainRage(me)) return { me, other: me === ann ? bo : ann };
    const turn = Number(await me.getByTestId("turn").textContent());
    await me.getByTestId("pass").click();
    await me.getByTestId("confirm-yes").click();
    for (const page of [ann, bo])
      await expect
        .poll(async () => Number(await page.getByTestId("turn").textContent()))
        .toBeGreaterThan(turn);
  }
  throw new Error("no player could gain rage in 8 turns");
}

test("Play online, Casual: Undo asks the other player; Allow takes the action back, Decline keeps it", async ({
  browser,
}) => {
  const { ann, bo } = await startOnline(browser, "casual");
  const { me, other } = await gainRageSomewhere(ann, bo);
  const seat = await me.getByTestId("board").getAttribute("data-bottom");
  const rage = me.getByTestId(`rage-${seat}`);
  await expect(rage).not.toHaveText("0");
  const before = Number(await rage.textContent()) - 1;

  await me.getByTestId("undo").click();
  await expect(me.getByTestId("online-undo-asked")).toBeVisible();
  await expect(other.getByTestId("online-undo-request")).toContainText(
    "asks to undo their last action",
  );
  // #824: gaining rage shows nothing new, so the request names no draw, search or reveal.
  await expect(other.getByTestId("online-undo-crosses")).toHaveCount(0);
  await other.getByTestId("online-undo-decline").click();
  await expect(other.getByTestId("online-undo-request")).toHaveCount(0);
  await expect(rage).toHaveText(String(before + 1));

  await me.getByTestId("undo").click();
  await other.getByTestId("online-undo-allow").click();
  await expect(rage).toHaveText(String(before));
  await expect(me.getByTestId("online-undo-asked")).toHaveCount(0);
});

test("Play online, Casual (#824): after passing the turn, the passer asks while it's the other player's move; the request names their draw, and Allow returns the turn", async ({
  browser,
}) => {
  const { ann, bo } = await startOnline(browser, "casual");
  const me = await decider(ann, bo);
  const other = me === ann ? bo : ann;
  // The hand settles after the draw before its cards light their places.
  await me.waitForTimeout(500);
  const turn = Number(await me.getByTestId("turn").textContent());
  await me.getByTestId("pass").click();
  await me.getByTestId("confirm-yes").click();
  for (const page of [ann, bo])
    await expect
      .poll(async () => Number(await page.getByTestId("turn").textContent()))
      .toBeGreaterThan(turn);

  // It's the other player's move (they drew, 7.2.2); the passer still has Undo.
  await expect(me.getByTestId("undo")).toBeEnabled();
  await me.getByTestId("undo").click();
  await expect(me.getByTestId("online-undo-asked")).toBeVisible();
  await expect(other.getByTestId("online-undo-crosses")).toContainText(
    "This takes back a draw",
  );
  await other.getByTestId("online-undo-allow").click();
  for (const page of [ann, bo])
    await expect(page.getByTestId("turn")).toHaveText(String(turn));
  await expect(me.getByTestId("pass")).toBeVisible();
});

test("Play online, Tournament: no Undo", async ({ browser }) => {
  const { ann, bo } = await startOnline(browser, "tournament");
  // Casual shows Undo (greyed until there is something to take back); Tournament never does.
  const me = await decider(ann, bo);
  await expect(me.getByTestId("pass")).toBeVisible();
  await expect(me.getByTestId("undo")).toHaveCount(0);
});

test("Play online: after a refresh, the history view shows earlier boards from the server", async ({
  browser,
}) => {
  const { ann, bo } = await startOnline(browser);
  // A few turns, then Ann refreshes: her browser has only the latest board.
  for (let i = 0; i < 3; i++) {
    const turnPlayer = await decider(ann, bo);
    const turn = Number(await turnPlayer.getByTestId("turn").textContent());
    await turnPlayer.getByTestId("pass").click();
    await turnPlayer.getByTestId("confirm-yes").click();
    for (const page of [ann, bo])
      await expect
        .poll(async () => Number(await page.getByTestId("turn").textContent()))
        .toBeGreaterThan(turn);
  }
  await ann.reload();
  await expect(ann.getByTestId("board")).toBeVisible();
  const now = Number(await ann.getByTestId("turn").textContent());
  await ann.getByTestId("log-line").first().click();
  await expect(ann.getByTestId("back-to-live")).toBeVisible();
  await expect
    .poll(async () => Number(await ann.getByTestId("turn").textContent()))
    .toBeLessThan(now);
  await ann.getByTestId("back-to-live").click();
  await expect(ann.getByTestId("turn")).toHaveText(String(now));
});

test("Play online: when the other player has been gone the claim time, Claim the win ends the game", async ({
  browser,
}) => {
  // Playwright's dev server sets a 4-second claim time (H2H_CLAIM_MS); the deployed one, 5 minutes.
  const { ann, bo, names } = await startOnline(browser);
  await bo.context().close();
  await expect(ann.getByTestId("online-waiting")).toContainText(
    `Waiting for ${names.bo}`,
  );
  await ann.getByTestId("online-claim").click({ timeout: 15_000 });
  await expect(ann.getByTestId("game-over-line")).toHaveAttribute(
    "data-outcome",
    /^win/,
  );
  // M9c: a line says what happened, so it doesn't read as a plain concession.
  await expect(ann.getByTestId("online-claimed")).toHaveText(
    `${names.ann} claimed the win after ${names.bo} was gone 0:04.`,
  );
});

test("M9c: the creator can cancel a game nobody joined; its link then says it has ended", async ({
  browser,
}) => {
  const run = Math.floor(Math.random() * 1e6);
  const ann = await signedIn(browser, `Ann ${run}`, "/online");
  await ann.getByTestId("online-create").click();
  await expect(ann).toHaveURL(/\/online\/[0-9a-f-]{36}$/);
  const link = await ann.getByTestId("online-link").inputValue();
  await ann.getByTestId("online-cancel").click();
  await expect(ann).toHaveURL(/\/online$/);
  const bo = await signedIn(browser, `Bo ${run}`, new URL(link).pathname);
  await expect(bo.getByTestId("online-missing")).toBeVisible();
});

test("M9c: if the player who must pick First / Second leaves, the other may pick after the claim time", async ({
  browser,
}) => {
  const run = Math.floor(Math.random() * 1e6);
  const ann = await signedIn(browser, `Ann ${run}`, "/online");
  await ann.getByTestId("online-create").click();
  await expect(ann).toHaveURL(/\/online\/[0-9a-f-]{36}$/);
  const link = await ann.getByTestId("online-link").inputValue();
  const bo = await signedIn(browser, `Bo ${run}`, new URL(link).pathname);
  await bo.getByTestId("online-join").click();
  const picker = await Promise.race([
    ann
      .getByTestId("online-pick-0")
      .waitFor()
      .then(() => ann),
    bo
      .getByTestId("online-pick-0")
      .waitFor()
      .then(() => bo),
  ]);
  const other = picker === ann ? bo : ann;
  await picker.context().close();
  await expect(other.getByTestId("online-picker-gone")).toBeVisible();
  // The dev server's claim time is 4 seconds (the deployed server: 5 minutes).
  await other.getByTestId("online-pick-0").click({ timeout: 15_000 });
  await expect(other.getByTestId("board")).toBeVisible();
});

test("M9c: a finished online game replays for each player, their own boards only, with the history view", async ({
  browser,
}) => {
  const { ann, bo } = await startOnline(browser);
  const gameUrl = ann.url();
  for (let i = 0; i < 2; i++) {
    const turnPlayer = await decider(ann, bo);
    const turn = Number(await turnPlayer.getByTestId("turn").textContent());
    await turnPlayer.getByTestId("pass").click();
    await turnPlayer.getByTestId("confirm-yes").click();
    for (const page of [ann, bo])
      await expect
        .poll(async () => Number(await page.getByTestId("turn").textContent()))
        .toBeGreaterThan(turn);
  }
  const end = await ann.getByTestId("turn").textContent();
  await bo.getByTestId("concede").click();
  await bo.getByTestId("confirm-yes").click();
  await expect(ann.getByTestId("game-over-line")).toBeVisible();

  await ann.goto(`${gameUrl}/replay`);
  await expect(ann.getByTestId("board")).toBeVisible();
  await expect(ann.getByTestId("game-over-line")).toHaveAttribute(
    "data-outcome",
    /^win/,
  );
  await ann.keyboard.press("Space");
  await expect(ann.getByTestId("turn")).toHaveText(end ?? "");
  // An earlier board comes from the server.
  await ann.getByTestId("log-line").first().click();
  await expect(ann.getByTestId("back-to-live")).toBeVisible();
  await expect
    .poll(async () => Number(await ann.getByTestId("turn").textContent()))
    .toBeLessThan(Number(end));
  // Not a game of yours: no replay.
  const run = Math.floor(Math.random() * 1e6);
  const carol = await signedIn(
    browser,
    `Carol ${run}`,
    `${new URL(gameUrl).pathname}/replay`,
  );
  await expect(carol.getByTestId("replay-missing")).toBeVisible();
});

test("M9d: the lobby shows an open game as it's made; Join from it plays; an unlisted game stays link only", async ({
  browser,
}) => {
  const run = Math.floor(Math.random() * 1e6);
  const bo = await signedIn(browser, `Bo ${run}`, "/online");
  const lobby = bo.getByTestId("online-lobby");
  const row = lobby
    .getByTestId("online-lobby-game")
    .filter({ hasText: `Ann ${run}` });
  await expect(lobby).toBeVisible();
  await expect(row).toHaveCount(0);

  // An unlisted game never shows.
  const zed = await signedIn(browser, `Zed ${run}`, "/online");
  await zed.getByTestId("online-listed").uncheck();
  await zed.getByTestId("online-create").click();
  await expect(zed).toHaveURL(/\/online\/[0-9a-f-]{36}$/);

  // Ann's listed game shows while Bo watches, without a reload.
  const ann = await signedIn(browser, `Ann ${run}`, "/online");
  await ann.getByTestId("online-mode").selectOption("tournament");
  await ann.getByTestId("online-create").click();
  await expect(ann).toHaveURL(/\/online\/[0-9a-f-]{36}$/);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Tournament");
  await expect(
    lobby.getByTestId("online-lobby-game").filter({ hasText: `Zed ${run}` }),
  ).toHaveCount(0);

  await row.getByTestId("online-lobby-join").click();
  await expect(bo).toHaveURL(ann.url());
  await bo.getByTestId("online-join").click();
  const picker = await Promise.race([
    ann
      .getByTestId("online-pick-0")
      .waitFor()
      .then(() => ann),
    bo
      .getByTestId("online-pick-0")
      .waitFor()
      .then(() => bo),
  ]);
  await picker.getByTestId("online-pick-0").click();
  await expect(ann.getByTestId("board")).toBeVisible();
  await expect(bo.getByTestId("board")).toBeVisible();
  // Joined: it leaves the lobby.
  const carol = await signedIn(browser, `Carol ${run}`, "/online");
  await expect(carol.getByTestId("online-lobby")).toBeVisible();
  await expect(
    carol.getByTestId("online-lobby-game").filter({ hasText: `Ann ${run}` }),
  ).toHaveCount(0);
});

/** Bo concedes; both see the game over. */
async function concedeBo(ann: Page, bo: Page) {
  await bo.getByTestId("concede").click();
  await bo.getByTestId("confirm-yes").click();
  await expect(ann.getByTestId("game-over-line")).toBeVisible();
  await expect(bo.getByTestId("game-over-line")).toBeVisible();
}

test("#251: at game over, Ann offers a rematch with her deck; Bo accepts with another; both are in the new game at the First / Second pick", async ({
  browser,
}) => {
  const { ann, bo } = await startOnline(browser);
  const first = ann.url();
  await concedeBo(ann, bo);
  await expect(ann.getByTestId("online-rematch-keep")).toBeChecked();
  await ann.getByTestId("online-rematch-offer").click();
  await expect(ann.getByTestId("online-rematch-waiting")).toBeVisible();
  await expect(bo.getByTestId("online-rematch-offered")).toContainText(
    "offers a rematch",
  );
  // Bo brings another deck (he played ESD02).
  await bo.getByTestId("online-rematch-other").check();
  await bo
    .getByTestId("online-rematch")
    .getByTestId("online-deck")
    .selectOption("official:ESD01");
  await bo.getByTestId("online-rematch-accept").click();
  // Both open the new game, at the First / Second pick (6.3.1.4): one picks, the other waits.
  for (const page of [ann, bo]) {
    await expect(page).toHaveURL(/\/online\/[0-9a-f-]{36}$/);
    await expect.poll(() => page.url()).not.toBe(first);
  }
  expect(ann.url()).toBe(bo.url());
  const picks = async (page: Page) =>
    (await page.getByTestId("online-pick-0").count()) +
    (await page.getByTestId("online-other-picks").count());
  await expect.poll(() => picks(ann)).toBe(1);
  await expect.poll(() => picks(bo)).toBe(1);
});

test("#251: Bo declines Ann's rematch; Ann is told, and may offer again", async ({
  browser,
}) => {
  const { ann, bo } = await startOnline(browser);
  await concedeBo(ann, bo);
  await ann.getByTestId("online-rematch-offer").click();
  await bo.getByTestId("online-rematch-decline").click();
  await expect(ann.getByTestId("online-rematch-declined")).toContainText(
    "declined the rematch",
  );
  await expect(ann.getByTestId("online-rematch-offer")).toBeEnabled();
});

test("#478 phase 4: with the Advisor allowed and agreed, a player turns theirs on and gets advice at their decision; the other player sees it's on", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { ann, bo, names } = await startOnline(browser, "casual", {
    agree: true,
  });
  const me = await decider(ann, bo);
  const other = me === ann ? bo : ann;
  const myName = me === ann ? names.ann : names.bo;
  await expect(other.getByTestId("online-advisor-opponent")).toHaveCount(0);
  // The box shows the server's state: it ticks once the server has it.
  const toggle = me.getByTestId("online-advisor-toggle");
  await toggle.click();
  await expect(toggle).toBeChecked();
  // Advice in the player's own browser: the move it would make, and why.
  await expect(me.getByTestId("advisor-pick")).toContainText("The bot would:", {
    timeout: 30_000,
  });
  // Paul, Dec 13: Agree / Disagree here too, saved to the game record by the server.
  await me.getByTestId("advisor-agree").click();
  await expect(me.getByTestId("advisor-answered")).toBeVisible();
  await expect(other.getByTestId("online-advisor-opponent")).toHaveText(
    `${myName}'s Advisor is on`,
  );
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(other.getByTestId("online-advisor-opponent")).toHaveCount(0);
});

test("#478 phase 4: if the joiner doesn't agree, neither player has the Advisor", async ({
  browser,
}) => {
  const { ann, bo } = await startOnline(browser, "casual", { agree: false });
  for (const page of [ann, bo])
    await expect(page.getByTestId("online-advisor-toggle")).toHaveCount(0);
});

test("#478 phase 4: a Tournament game doesn't offer the Advisor", async ({
  browser,
}) => {
  const page = await signedIn(browser, `Ty ${Math.random()}`, "/online");
  await page.getByTestId("online-mode").selectOption("tournament");
  await expect(page.getByTestId("online-advisor")).toHaveCount(0);
  await page.getByTestId("online-mode").selectOption("casual");
  await expect(page.getByTestId("online-advisor")).toBeVisible();
});

test("#768: at an online game's end, both players get Download game log and Return to Home; Home leaves the table", async ({
  browser,
}) => {
  const { ann, bo } = await startOnline(browser);
  await concedeBo(ann, bo);
  for (const page of [ann, bo]) {
    await expect(page.getByTestId("download-log")).toBeVisible();
    await expect(page.getByTestId("return-home")).toBeVisible();
  }
  const [download] = await Promise.all([
    ann.waitForEvent("download"),
    ann.getByTestId("download-log").click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^gojisim-\d{4}-\d{2}-\d{2}-[a-z0-9-]+-vs-[a-z0-9-]+\.txt$/,
  );
  const { readFileSync } = await import("node:fs");
  const text = readFileSync(await download.path(), "utf8");
  expect(text.split("\n")[0]).toMatch(/^GojiSim game log, /);
  expect(text.trimEnd().split("\n").at(-1)).toMatch(/^You win \(.+\)$/);
  await bo.getByTestId("return-home").click();
  await expect(bo).toHaveURL(/\/$/);
  // Ann's finished game stays as it was.
  await expect(ann.getByTestId("game-over-line")).toHaveAttribute(
    "data-outcome",
    /^win/,
  );
});
