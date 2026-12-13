import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { fixture, loadFixture, testSite } from "./helpers";

test.use({ viewport: { width: 1440, height: 900 } });

/**
 * M13b: the Test Site panel (Bad Bot!, Report bug, Test settings), the record upload at game end
 * and with Bad Bot!, Show opponent's hand mid-game, and the server's Test Site switch. The dev
 * server stores uploads in `apps/web/e2e-records/` (playwright.config.ts).
 */

const RECORDS = new URL("../e2e-records/", import.meta.url).pathname;

/** Every uploaded record's text. */
function uploads(): string[] {
  if (!existsSync(RECORDS)) return [];
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory()
        ? walk(path)
        : [readFileSync(path, "utf8")];
    });
  return walk(RECORDS);
}

/** The uploaded records whose text holds `marker`, parsed. */
const uploadsWith = (marker: string) =>
  uploads()
    .filter((text) => text.includes(marker))
    .map((text) => JSON.parse(text) as Record<string, unknown>);

/** A text no other test or run uses, to find this test's upload. */
const marker = (name: string) =>
  `${name} ${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Fills a Bad Bot! or Report bug popup. */
async function fill(page: Page, name: string, text: string) {
  await page.getByTestId("report-name").fill(name);
  await page.getByTestId("report-text").fill(text);
}

/** Report bug's Send: the record it uploads, parsed. */
async function reportBug(page: Page, text = "the board froze") {
  await (await testSite(page)).getByTestId("report-bug").click();
  await fill(page, "Dr. Serizawa", text);
  const [request] = await Promise.all([
    page.waitForRequest(
      (r) => r.url().endsWith("/api/games") && r.method() === "POST",
    ),
    page.getByTestId("report-submit").click(),
  ]);
  await expect((await testSite(page)).getByTestId("test-site-note")).toHaveText(
    "Thanks, sent.",
  );
  return JSON.parse(request.postData() ?? "{}") as Record<string, unknown>;
}

async function concede(page: Page) {
  await page.getByTestId("concede").click();
  await page.getByTestId("confirm-yes").click();
  await expect(page.getByTestId("game-over-modal")).toBeVisible();
}

test("the panel: Bad Bot! and Report bug show with Test settings folded; open and closed is saved", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  const panel = page.getByTestId("test-site");
  await expect(panel).toContainText("Test Site");
  await expect(panel.getByTestId("trefoil")).toHaveCount(2);
  await expect((await testSite(page)).getByTestId("bad-bot")).toHaveText(
    "Bad Bot!",
  );
  await expect((await testSite(page)).getByTestId("report-bug")).toHaveText(
    "Report bug",
  );
  // Folded by default: the settings and the help are out of sight.
  await expect(
    (await testSite(page)).getByTestId("setting-share-games"),
  ).toBeHidden();
  await (await testSite(page)).getByTestId("test-settings").click();
  await expect(
    (await testSite(page)).getByTestId("setting-share-games"),
  ).toBeChecked();
  await expect(panel).toContainText(
    "Sends the game record, including both decks, to the GojiSim server.",
  );
  await expect(
    (await testSite(page)).getByTestId("show-opponent-hand"),
  ).toBeVisible();
  // The help opens to its two paragraphs.
  await expect(
    (await testSite(page)).getByTestId("which-button-bad-bot"),
  ).toBeHidden();
  await (await testSite(page)).getByTestId("which-button").click();
  await expect(
    (await testSite(page)).getByTestId("which-button-bad-bot"),
  ).toContainText("Bad Bot! The bot made a bad move.");
  await expect(
    (await testSite(page)).getByTestId("which-button-report-bug"),
  ).toContainText("Report bug: something in the game itself is wrong");
  // Both stay open after a reload, and fold again.
  await loadFixture(page, "hand-five");
  await expect(
    (await testSite(page)).getByTestId("setting-share-games"),
  ).toBeVisible();
  await expect(
    (await testSite(page)).getByTestId("which-button-bad-bot"),
  ).toBeVisible();
  await (await testSite(page)).getByTestId("test-settings").click();
  await loadFixture(page, "hand-five");
  await expect(
    (await testSite(page)).getByTestId("setting-share-games"),
  ).toBeHidden();
  // Share finished games and Show opponent's hand left Settings and the new-game screen.
  await page.getByTestId("settings").click();
  await expect(
    page.locator("details").filter({ hasText: "Bot delay" }),
  ).not.toContainText("Share finished games");
  await page.goto("/play");
  await expect(page.getByTestId("show-opponent-hand")).toHaveCount(0);
});

test("Report bug: a popup needs a name and a text, Esc cancels, and Send uploads the record with the report; the name is pre-filled next time", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  await (await testSite(page)).getByTestId("report-bug").click();
  const modal = page.getByTestId("bug-modal");
  await expect(modal).toContainText("What went wrong?");
  await expect(modal).toContainText("What happened, and what did you expect?");
  await expect(page.getByTestId("report-name")).toHaveAttribute(
    "placeholder",
    "Dr. Serizawa? Put your name here",
  );
  const submit = page.getByTestId("report-submit");
  await expect(submit).toHaveText("Send");
  await expect(submit).toBeDisabled();
  await page.getByTestId("report-text").fill("cards vanished");
  await expect(submit).toBeDisabled();
  await page.getByTestId("report-name").fill("Dr. Serizawa");
  await expect(submit).toBeEnabled();
  // #214: the report will also go to the community's #bugs, unless opted out.
  await expect(page.getByTestId("report-community")).toContainText("#bugs");
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  // Esc closed only the popup: the game is still on.
  await expect(page.getByTestId("board")).toBeVisible();

  const text = marker("the zone stayed lit");
  const record = await reportBug(page, text);
  const reports = record["bugReports"] as Record<string, unknown>[];
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({
    text,
    reporter: "Dr. Serizawa",
    actionIndex: record["position"],
    community: "named",
  });
  // Stored on the server as sent.
  await expect.poll(() => uploadsWith(text).length).toBe(1);
  // The name comes back filled in, in Bad Bot! too.
  await (await testSite(page)).getByTestId("report-bug").click();
  await expect(page.getByTestId("report-name")).toHaveValue("Dr. Serizawa");
  await page.getByTestId("report-cancel").click();
  await (await testSite(page)).getByTestId("bad-bot").click();
  await expect(page.getByTestId("report-name")).toHaveValue("Dr. Serizawa");
});

test("Report bug (#105) records the open choice as shown, the last uncaught error, and the last answer", async ({
  page,
}) => {
  await loadFixture(page, "target");
  await expect(page.getByTestId("choice-modal")).toBeVisible();
  // A made-up uncaught error in the page.
  await page.evaluate(() =>
    setTimeout(() => {
      throw new Error("made-up crash for #105");
    }),
  );
  const first = await reportBug(page, marker("choice open"));
  const [report] = first["bugReports"] as Record<string, unknown>[];
  expect(report?.["choice"]).toMatchObject({ kind: "target" });
  const choice = report?.["choice"] as { heading: string; options: string[] };
  expect(choice.heading).toMatch(/^You are /);
  expect(choice.options.length).toBeGreaterThan(0);
  expect(report?.["lastError"]).toMatchObject({
    source: "window",
    message: "made-up crash for #105",
  });
  // Nothing answered yet in this game (a loaded record starts clean).
  expect(report?.["lastAnswer"]).toBeUndefined();
  // Answer the choice, then report again: the answer is there, in battle-log wording.
  await page.getByTestId("choice-option").first().click();
  await expect(page.getByTestId("choice-modal")).toHaveCount(0);
  const second = await reportBug(page, marker("after the answer"));
  const reports = second["bugReports"] as Record<string, unknown>[];
  expect(reports.at(-1)?.["lastAnswer"]).toMatchObject({
    action: { type: "choose", player: "P1" },
  });
  expect((reports.at(-1)?.["lastAnswer"] as { label: string }).label).not.toBe(
    "",
  );
});

test("a crash (#95): the first error from the app's own scripts uploads the game once, with one toast; other errors don't", async ({
  page,
}) => {
  let posts = 0;
  page.on("response", (r) => {
    if (r.url().endsWith("/api/games") && r.request().method() === "POST")
      posts++;
  });
  await loadFixture(page, "hand-five");
  // Not the app's: thrown from the test's own evaluate (no script on the site's origin).
  await page.evaluate(() =>
    setTimeout(() => {
      throw new Error("not the app's error");
    }),
  );
  await page.waitForTimeout(500);
  expect(posts).toBe(0);
  await expect(page.getByTestId("crash-toast")).toHaveCount(0);
  // The app's: a made-up error from a script on the site's own origin (served by the test).
  const message = marker("made-up crash for #95");
  const serve = (name: string, text: string) =>
    page.route(`**/${name}`, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `setTimeout(() => { throw new Error(${JSON.stringify(text)}); });`,
      }),
    );
  await serve("made-up-crash.js", message);
  await page.addScriptTag({ url: "/made-up-crash.js" });
  await expect(page.getByTestId("crash-toast")).toHaveText(
    "Something went wrong and was sent to us. Report bug lets you add what you were doing.",
  );
  await expect.poll(() => uploadsWith(message).length).toBe(1);
  const [record] = uploadsWith(message);
  expect(record?.["crash"]).toMatchObject({ message, source: "window" });
  // Once per game: a second app error sends nothing more.
  const sent = posts;
  await serve("made-up-crash-2.js", "a second crash");
  await page.addScriptTag({ url: "/made-up-crash-2.js" });
  await page.waitForTimeout(800);
  expect(posts).toBe(sent);
  expect(uploadsWith("a second crash")).toHaveLength(0);
});

test("Report bug and Bad Bot! wait during the First / Second pick", async ({
  page,
}) => {
  await page.goto("/play?mode=bot");
  await page.getByTestId("seed-input").fill("2");
  await page.getByTestId("start-game").click();
  await expect(page.getByTestId("first-pick")).toBeVisible();
  await expect((await testSite(page)).getByTestId("report-bug")).toBeDisabled();
  await expect((await testSite(page)).getByTestId("bad-bot")).toBeDisabled();
  await page.getByTestId("first-pick-card-0").click();
  await page.getByTestId("first-pick-continue").click();
  await expect((await testSite(page)).getByTestId("report-bug")).toBeEnabled();
  // Bad Bot! before the bot's first move: `latestBotMove` in collection.test.ts.
});

test("Bad Bot!: the popup names the bot's last move, needs a name and a text, Esc cancels; Send uploads the record with the report", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  await (await testSite(page)).getByTestId("bad-bot").click();
  const modal = page.getByTestId("badBot-modal");
  await expect(modal).toContainText("What did the bot do wrong?");
  await expect(modal).toContainText(
    "Why was this a bad move? What would you have done?",
  );
  await expect(page.getByTestId("bad-bot-move")).toContainText("Bot (");
  await expect(page.getByTestId("bad-bot-move")).toContainText(/Turn \d+, /);
  await expect(page.getByTestId("report-submit")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);

  const text = marker("it wasted its best card");
  await (await testSite(page)).getByTestId("bad-bot").click();
  await fill(page, "Dr. Serizawa", text);
  // #214: #bot-feedback, here without the name; "Don't post publicly" rules out the name choice.
  await expect(page.getByTestId("report-community")).toContainText(
    "#bot-feedback",
  );
  await page.getByTestId("report-not-public").check();
  await expect(page.getByTestId("report-without-name")).toBeDisabled();
  await page.getByTestId("report-not-public").uncheck();
  await page.getByTestId("report-without-name").check();
  await page.getByTestId("report-submit").click();
  await expect((await testSite(page)).getByTestId("test-site-note")).toHaveText(
    "Thanks, sent.",
  );
  await expect.poll(() => uploadsWith(text).length).toBe(1);
  const [sent] = uploadsWith(text);
  const feedback = sent?.["botFeedback"] as Record<string, unknown>[];
  expect(feedback[0]).toMatchObject({
    kind: "bad",
    text,
    reporter: "Dr. Serizawa",
    community: "anonymous",
  });
  expect(String(feedback[0]?.["label"])).toMatch(/^Bot \(.*\(Turn \d+, /);
  // The game goes on; the finished game's upload carries the report again, into the same file.
  await concede(page);
  await expect
    .poll(() =>
      uploadsWith(text).map(
        (r) => (r["actions"] as { type: string }[]).at(-1)?.type,
      ),
    )
    .toEqual(["concede"]);
  // And Report bug's upload has it too.
  const record = await reportBug(page);
  expect(record["botFeedback"]).toEqual(feedback);
});

test('#330: Bad Bot! lists a choice the bot made on your turn, marked "(on your turn)", and its report points at it', async ({
  page,
}) => {
  // The discard-bot-turn fixture stops at P1's discard during P2's turn. With the seats swapped,
  // the bot (P1) makes that discard on your (P2's) turn.
  await loadFixture(page, "discard-bot-turn", {
    seats: {
      P1: { kind: "bot", bot: "ismcts", settings: { difficulty: 20 } },
      P2: { kind: "human" },
    },
  });
  const choiceAt = (fixture("discard-bot-turn")["actions"] as unknown[]).length;
  // The bot answers the discard first (a report window open would make it wait): one more of its
  // lines in the battle log.
  const botLines = async () =>
    ((await page.getByTestId("log-panel").textContent()) ?? "").split(
      "Bot (Easy):",
    ).length;
  const before = await botLines();
  await expect.poll(botLines, { timeout: 15_000 }).toBeGreaterThan(before);
  await (await testSite(page)).getByTestId("bad-bot").click();
  const option = page
    .getByTestId("bad-bot-move-option")
    .filter({ hasText: "(on your turn)" });
  await expect(option.first()).toBeVisible({ timeout: 15_000 });
  await expect(option.first()).toHaveAttribute(
    "data-action-index",
    String(choiceAt),
  );
  await option.first().click();
  const text = marker("the discard on my turn");
  await fill(page, "Dr. Serizawa", text);
  await page.getByTestId("report-submit").click();
  await expect.poll(() => uploadsWith(text).length).toBe(1);
  const [sent] = uploadsWith(text);
  const feedback = sent?.["botFeedback"] as Record<string, unknown>[];
  expect(feedback[0]).toMatchObject({ kind: "bad", actionIndex: choiceAt });
});

test("one file per game: two Bad Bot! reports and the game end leave one stored file", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  const first = marker("first report");
  const second = marker("second report");
  for (const text of [first, second]) {
    await (await testSite(page)).getByTestId("bad-bot").click();
    await fill(page, "Dr. Serizawa", text);
    await page.getByTestId("report-submit").click();
    await expect(
      (await testSite(page)).getByTestId("test-site-note"),
    ).toHaveText("Thanks, sent.");
  }
  await concede(page);
  // One file holds both reports and the finished game, named by its gameId.
  await expect
    .poll(() =>
      uploadsWith(first).map(
        (r) => (r["actions"] as { type: string }[]).at(-1)?.type,
      ),
    )
    .toEqual(["concede"]);
  const [stored] = uploadsWith(first);
  expect(uploadsWith(second)).toHaveLength(1);
  expect(
    (stored?.["botFeedback"] as { text: string }[]).map((f) => f.text),
  ).toEqual([first, second]);
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) =>
      statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [name],
    );
  expect(files(RECORDS)).toContain(`${String(stored?.["gameId"])}.json`);
});

test("Good Bot!: Report bug on top, then Good Bot! and Bad Bot!; the popup names the move in plain words, and Send uploads a good report", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  // Report bug on its own row, then Good Bot! left of Bad Bot! below it.
  const report = await (
    await testSite(page)
  )
    .getByTestId("report-bug")
    .boundingBox();
  const good = await (
    await testSite(page)
  )
    .getByTestId("good-bot")
    .boundingBox();
  const bad = await (await testSite(page)).getByTestId("bad-bot").boundingBox();
  if (!report || !good || !bad) throw new Error("no box");
  expect(good.y).toBeGreaterThan(report.y + report.height - 1);
  expect(Math.abs(good.y - bad.y)).toBeLessThan(2);
  expect(good.x).toBeLessThan(bad.x);
  await (await testSite(page)).getByTestId("good-bot").click();
  const modal = page.getByTestId("goodBot-modal");
  await expect(modal).toContainText("What did the bot do right?");
  await expect(modal).toContainText("Why was this a good play?");
  await expect(page.getByTestId("report-name")).toHaveAttribute(
    "placeholder",
    "Dr. Serizawa? Put your name here",
  );
  // The move in announcement wording ("Bot (Medium): plays …"), with turn and phase.
  await expect(page.getByTestId("bad-bot-move-option").first()).toContainText(
    /^Bot \([^)]+\): [a-z]/,
  );
  await expect(page.getByTestId("bad-bot-move")).toContainText(/Turn \d+, /);
  await expect(page.getByTestId("report-submit")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);

  const text = marker("it kept its blocker in zone 8");
  await (await testSite(page)).getByTestId("good-bot").click();
  await fill(page, "Dr. Serizawa", text);
  await page.getByTestId("report-submit").click();
  await expect((await testSite(page)).getByTestId("test-site-note")).toHaveText(
    "Thanks, sent.",
  );
  await expect.poll(() => uploadsWith(text).length).toBe(1);
  const feedback = uploadsWith(text)[0]?.["botFeedback"] as Record<
    string,
    unknown
  >[];
  expect(feedback.at(-1)).toMatchObject({
    kind: "good",
    text,
    reporter: "Dr. Serizawa",
  });
  // The help lists the three buttons in the panel's order.
  await (await testSite(page)).getByTestId("test-settings").click();
  await (await testSite(page)).getByTestId("which-button").click();
  await expect(
    (await testSite(page)).getByTestId("which-button-good-bot"),
  ).toHaveText(
    "Good Bot!: the bot made a good play. Tell us what it did right, so later changes don't break it.",
  );
  const order = await page
    .locator('[data-testid^="which-button-"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  expect(order).toEqual([
    "which-button-report-bug",
    "which-button-good-bot",
    "which-button-bad-bot",
    "which-button-idea",
  ]);
});

test("Bad Bot! (#106): the popup lists the bot's recent moves, newest first with the latest picked; sending an earlier one uploads its action index", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  await (await testSite(page)).getByTestId("bad-bot").click();
  const options = page.getByTestId("bad-bot-move-option");
  // hand-five's bot turn: several plays and a search, then a Pass (the latest).
  expect(await options.count()).toBeGreaterThan(1);
  const indices = (await options.evaluateAll((els) =>
    els.map((e) => Number(e.getAttribute("data-action-index"))),
  )) as number[];
  expect([...indices].sort((x, y) => y - x)).toEqual(indices);
  await expect(options.first().locator("input")).toBeChecked();
  await expect(options.first()).toContainText("passes");
  await options.nth(1).click();
  await expect(options.nth(1).locator("input")).toBeChecked();
  const text = marker("the second Mechagodzilla play was the bad one");
  await fill(page, "Dr. Serizawa", text);
  await page.getByTestId("report-submit").click();
  await expect((await testSite(page)).getByTestId("test-site-note")).toHaveText(
    "Thanks, sent.",
  );
  await expect.poll(() => uploadsWith(text).length).toBe(1);
  const feedback = uploadsWith(text)[0]?.["botFeedback"] as Record<
    string,
    unknown
  >[];
  expect(feedback.at(-1)).toMatchObject({
    kind: "bad",
    actionIndex: indices[1],
    text,
  });
});

test("Monster Island Mailbox (#107): its own row under Good Bot! and Bad Bot!; the popup needs a name and a text, Esc cancels, and Send uploads an idea at once", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  const good = await (
    await testSite(page)
  )
    .getByTestId("good-bot")
    .boundingBox();
  const idea = await (await testSite(page)).getByTestId("idea").boundingBox();
  if (!good || !idea) throw new Error("no box");
  expect(idea.y).toBeGreaterThan(good.y + good.height - 1);
  await expect((await testSite(page)).getByTestId("idea")).toHaveText(
    "Monster Island Mailbox",
  );
  await (await testSite(page)).getByTestId("idea").click();
  const modal = page.getByTestId("idea-modal");
  await expect(modal).toContainText("Monster Island Mailbox");
  await expect(modal).toContainText("What would make GojiSim better?");
  await expect(page.getByTestId("bad-bot-move")).toHaveCount(0);
  await expect(page.getByTestId("report-submit")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);

  const text = marker("a deck builder would be great");
  await (await testSite(page)).getByTestId("idea").click();
  await fill(page, "Dr. Serizawa", text);
  await page.getByTestId("report-submit").click();
  await expect((await testSite(page)).getByTestId("test-site-note")).toHaveText(
    "Thanks, sent.",
  );
  await expect.poll(() => uploadsWith(text).length).toBe(1);
  const ideas = uploadsWith(text)[0]?.["ideas"] as Record<string, unknown>[];
  expect(ideas).toEqual([
    expect.objectContaining({
      kind: "idea",
      text,
      reporter: "Dr. Serizawa",
    }),
  ]);
  // Not a bug report or a bot report.
  expect(uploadsWith(text)[0]?.["bugReports"]).toBeUndefined();
  expect(uploadsWith(text)[0]?.["botFeedback"]).toBeUndefined();
  await (await testSite(page)).getByTestId("test-settings").click();
  await (await testSite(page)).getByTestId("which-button").click();
  await expect(
    (await testSite(page)).getByTestId("which-button-idea"),
  ).toHaveText(
    "Monster Island Mailbox: an idea or an improvement for GojiSim, anything that isn't a bug. Your note is sent to us with the game.",
  );
});

test("Monster Island Mailbox works during the First / Second pick and after the game; with sharing off it says nothing can be sent", async ({
  page,
}) => {
  await page.goto("/play?mode=bot");
  await page.getByTestId("seed-input").fill("2");
  await page.getByTestId("start-game").click();
  await expect(page.getByTestId("first-pick")).toBeVisible();
  await expect((await testSite(page)).getByTestId("idea")).toBeEnabled();
  const during = marker("idea during the pick");
  await (await testSite(page)).getByTestId("idea").click();
  await fill(page, "Dr. Serizawa", during);
  await page.getByTestId("report-submit").click();
  await expect((await testSite(page)).getByTestId("test-site-note")).toHaveText(
    "Thanks, sent.",
  );
  await expect.poll(() => uploadsWith(during).length).toBe(1);
  // The pick is still open, then the game goes on.
  await page.getByTestId("first-pick-card-0").click();
  await page.getByTestId("first-pick-continue").click();
  await concede(page);
  const after = marker("idea after the game");
  await (await testSite(page)).getByTestId("idea").click();
  await fill(page, "Dr. Serizawa", after);
  await page.getByTestId("report-submit").click();
  await expect.poll(() => uploadsWith(after).length).toBe(1);

  await (await testSite(page)).getByTestId("test-settings").click();
  await (await testSite(page)).getByTestId("setting-share-games").uncheck();
  await (await testSite(page)).getByTestId("idea").click();
  await expect(page.getByTestId("idea-sharing-off")).toContainText(
    "nothing can be sent",
  );
  await expect(page.getByTestId("report-submit")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("idea-modal")).toHaveCount(0);
});

test("Good Bot! with sharing off says nothing can be sent, with no download", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  await (await testSite(page)).getByTestId("test-settings").click();
  await (await testSite(page)).getByTestId("setting-share-games").uncheck();
  await (await testSite(page)).getByTestId("good-bot").click();
  await expect(page.getByTestId("good-bot-sharing-off")).toContainText(
    "nothing can be sent",
  );
  await expect(page.getByTestId("report-submit")).toHaveCount(0);
  await expect(page.getByTestId("bad-bot-report-bug")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("goodBot-modal")).toHaveCount(0);
});

test("a failed Bad Bot! send says so, and the report goes with the finished game", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  await page.route("/api/games", (route) => route.abort(), { times: 1 });
  const text = marker("it never blocked");
  await (await testSite(page)).getByTestId("bad-bot").click();
  await fill(page, "Dr. Serizawa", text);
  await page.getByTestId("report-submit").click();
  await expect((await testSite(page)).getByTestId("test-site-note")).toHaveText(
    "Couldn't send. It will be sent with the finished game, and Report bug includes it.",
  );
  expect(uploadsWith(text)).toHaveLength(0);
  await concede(page);
  await expect.poll(() => uploadsWith(text).length).toBe(1);
});

test("with sharing off nothing is sent: Bad Bot! points to Report bug, which downloads the file", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  await (await testSite(page)).getByTestId("test-settings").click();
  await (await testSite(page)).getByTestId("setting-share-games").uncheck();
  let posts = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/games") && r.method() === "POST") posts++;
  });
  await (await testSite(page)).getByTestId("bad-bot").click();
  await expect(page.getByTestId("bad-bot-sharing-off")).toBeVisible();
  await expect(page.getByTestId("report-submit")).toHaveCount(0);
  await page.getByTestId("bad-bot-report-bug").click();
  await expect(page.getByTestId("bug-modal")).toBeVisible();
  await expect(page.getByTestId("report-bug-sharing-off")).toContainText(
    "the game file downloads instead",
  );
  await expect(page.getByTestId("report-submit")).toHaveText("Download");
  await fill(page, "Dr. Serizawa", "the board froze");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("report-submit").click(),
  ]);
  const record = JSON.parse(
    readFileSync(await download.path(), "utf8"),
  ) as Record<string, unknown>;
  expect(record["bugReports"]).toMatchObject([{ text: "the board froze" }]);
  await expect(
    (await testSite(page)).getByTestId("test-site-note"),
  ).toContainText("Send the file to Paul");
  await concede(page);
  // The game-over upload would have gone out by now.
  await page.waitForTimeout(500);
  expect(posts).toBe(0);
});

test("a game that ends here uploads once; a finished game loaded from a file doesn't", async ({
  page,
}) => {
  // This page's uploads only: other workers upload their own games to the same folder.
  let posts = 0;
  // A response, not "requestfinished": the page never reads the upload's answer body.
  page.on("response", (r) => {
    if (r.url().endsWith("/api/games") && r.request().method() === "POST")
      posts++;
  });
  await loadFixture(page, "hand-five");
  await concede(page);
  await expect.poll(() => posts).toBe(1);
  // Report bug sends it once more (its own upload).
  const record = await reportBug(page);
  await expect.poll(() => posts).toBe(2);
  // Loading the finished record shows the end without sending it again.
  await page.goto("/play?mode=bot");
  await page.getByTestId("load-record").setInputFiles({
    name: "finished.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(record)),
  });
  await expect(page.getByTestId("game-over-modal")).toBeVisible();
  await page.waitForTimeout(500);
  expect(posts).toBe(2);
});

test("Show opponent's hand mid-game: it asks first, Cancel leaves it off, and the record keeps the flag and where it was turned on, even after turning it off", async ({
  page,
}) => {
  await loadFixture(page, "hand-five");
  const backs = page
    .getByTestId("opponent-hand")
    .getByTestId("opponent-card-back");
  await expect(backs.first()).toBeVisible();
  await (await testSite(page)).getByTestId("test-settings").click();
  const toggle = (await testSite(page)).getByTestId("show-opponent-hand");
  // It stays unchecked until the warning is confirmed, so click rather than check().
  await toggle.click();
  const dialog = page.getByTestId("confirm-dialog");
  await expect(dialog).toContainText("Show the bot's hand?");
  await expect(page.getByTestId("show-hand-warning")).toHaveText(
    "This game will be left out of your statistics, and achievement progress won't count for it.",
  );
  await page.getByTestId("confirm-cancel").click();
  await expect(toggle).not.toBeChecked();
  await expect(backs.first()).toBeVisible();
  expect((await reportBug(page))["showOpponentHand"]).toBeUndefined();

  await toggle.click();
  await expect(page.getByTestId("confirm-yes")).toHaveText("Show hand");
  await page.getByTestId("confirm-yes").click();
  await expect(toggle).toBeChecked();
  await expect(backs).toHaveCount(0);
  const record = await reportBug(page);
  expect(record).toMatchObject({
    showOpponentHand: true,
    showOpponentHandAt: (record["actions"] as unknown[]).length,
    excludedFromAchievements: true,
  });
  await toggle.uncheck();
  await expect(backs.first()).toBeVisible();
  expect(await reportBug(page)).toMatchObject({
    showOpponentHand: true,
    excludedFromAchievements: true,
  });
});

test("turned on during the First / Second pick, the game is flagged from action 0", async ({
  page,
}) => {
  await page.goto("/play?mode=bot");
  await page.getByTestId("seed-input").fill("2");
  await page.getByTestId("start-game").click();
  await expect(page.getByTestId("first-pick")).toBeVisible();
  await (await testSite(page)).getByTestId("test-settings").click();
  await (await testSite(page)).getByTestId("show-opponent-hand").click();
  await page.getByTestId("confirm-yes").click();
  await page.getByTestId("first-pick-card-0").click();
  await page.getByTestId("first-pick-continue").click();
  await expect(
    page.getByTestId("opponent-hand").getByTestId("card").first(),
  ).toBeVisible();
  expect(await reportBug(page)).toMatchObject({
    showOpponentHand: true,
    showOpponentHandAt: 0,
    excludedFromAchievements: true,
  });
});

test("with the Test Site off (the server's switch), the panel and the opponent's hand are gone and nothing uploads", async ({
  page,
}) => {
  await page.route("/api/config", (route) =>
    route.fulfill({ json: { testSite: false } }),
  );
  let posts = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/games") && r.method() === "POST") posts++;
  });
  // A record flagged to show the hand still loads and replays, with backs only.
  await loadFixture(page, "hand-five", { showOpponentHand: true });
  await expect(page.getByTestId("test-site")).toHaveCount(0);
  await expect(page.getByTestId("bad-bot")).toHaveCount(0);
  await expect(
    page.getByTestId("opponent-hand").getByTestId("opponent-card-back").first(),
  ).toBeVisible();
  await concede(page);
  await page.waitForTimeout(500);
  expect(posts).toBe(0);
});

for (const theme of ["showa", "dark", "grey", "light"] as const)
  test(`the Test Site panel and popups meet WCAG AA contrast in the ${theme} theme (axe)`, async ({
    page,
  }) => {
    await page.addInitScript((t) => {
      window.localStorage.setItem(
        "gojisim.settings",
        JSON.stringify({
          animation: "off",
          theme: t,
          testSettingsOpen: true,
          whichButtonOpen: true,
        }),
      );
    }, theme);
    await loadFixture(page, "hand-five");
    const check = async () => {
      const results = await new AxeBuilder({ page })
        .include('[data-testid="test-site"]')
        .withRules(["color-contrast"])
        .analyze();
      return results.violations.flatMap((v) =>
        v.nodes.map((n) => `${n.target.join(" ")}: ${n.failureSummary ?? ""}`),
      );
    };
    await expect(
      (await testSite(page)).getByTestId("which-button-bad-bot"),
    ).toBeVisible();
    expect(await check()).toEqual([]);
    await (await testSite(page)).getByTestId("bad-bot").click();
    const popup = await new AxeBuilder({ page })
      .include('[data-testid="badBot-modal"]')
      .withRules(["color-contrast"])
      .analyze();
    expect(
      popup.violations.flatMap((v) => v.nodes.map((n) => n.target)),
    ).toEqual([]);
  });
