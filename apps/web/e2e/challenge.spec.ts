import { createPrivateKey, sign } from "node:crypto";
import { type Browser, expect, type Page, test } from "@playwright/test";

/*
 * #600: a Discord `/challenge`, end to end on the dev server. The test signs Discord's
 * interactions with a test-only key (its public half is `DISCORD_PUBLIC_KEY` in
 * `playwright.config.ts`), challenges one dev player from another, accepts, then both open the
 * Play link and play: the game starts for the two of them, and a third player can't join.
 */

const PRIVATE_KEY_HEX =
  "6b0e358f7c16f5c930c67e83679560e907f3b9f08a4ef37a9ed541db55164d60";
const PUBLIC_KEY_HEX =
  "28f16bcac2fc60ba0e0bcc582856c191dc8112806c3a8a51061e8adceda50016";
const key = createPrivateKey({
  key: {
    kty: "OKP",
    crv: "Ed25519",
    d: Buffer.from(PRIVATE_KEY_HEX, "hex").toString("base64url"),
    x: Buffer.from(PUBLIC_KEY_HEX, "hex").toString("base64url"),
  },
  format: "jwk",
});

test.use({ viewport: { width: 1440, height: 900 } });

/** A dev player's id, as the dev sign-in makes it (`devSignIn.ts`). */
const devId = (name: string) => `dev-${name.toLowerCase().replace(/ /g, "-")}`;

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

/** One interaction to the dev server's endpoint, signed as Discord signs it. */
async function interact(page: Page, interaction: object) {
  const body = JSON.stringify(interaction);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = sign(null, Buffer.from(timestamp + body), key).toString(
    "hex",
  );
  const res = await page.request.post("/api/discord/interactions", {
    data: body,
    headers: {
      "content-type": "application/json",
      "x-signature-ed25519": signature,
      "x-signature-timestamp": timestamp,
    },
  });
  expect(res.status()).toBe(200);
  return (await res.json()) as {
    type: number;
    data: {
      content: string;
      flags?: number;
      components: { components: { custom_id?: string; url?: string }[] }[];
    };
  };
}

test("#600: a /challenge accepted in Discord opens a game for the two players from its Play link", async ({
  browser,
}) => {
  const run = Math.floor(Math.random() * 1e6);
  const names = { ann: `Ann ${run}`, bo: `Bo ${run}`, cy: `Cy ${run}` };
  const ann = await signedIn(browser, names.ann, "/");

  // An unsigned request is refused.
  const bad = await ann.request.post("/api/discord/interactions", {
    data: "{}",
    headers: {
      "x-signature-ed25519": "00".repeat(64),
      "x-signature-timestamp": "1",
    },
  });
  expect(bad.status()).toBe(401);

  const posted = await interact(ann, {
    type: 2,
    member: { user: { id: devId(names.ann), global_name: names.ann } },
    data: {
      name: "challenge",
      options: [{ name: "player", type: 6, value: devId(names.bo) }],
      resolved: {
        users: {
          [devId(names.bo)]: { id: devId(names.bo), global_name: names.bo },
        },
      },
    },
  });
  const accept = posted.data.components[0]?.components[0]?.custom_id as string;
  // Someone else's click doesn't count.
  const notYours = await interact(ann, {
    type: 3,
    member: { user: { id: devId(names.ann) } },
    data: { custom_id: accept },
  });
  expect(notYours.data.content).toBe("This challenge isn't for you.");
  const accepted = await interact(ann, {
    type: 3,
    member: { user: { id: devId(names.bo) } },
    data: { custom_id: accept },
  });
  const url = accepted.data.components[0]?.components[0]?.url as string;
  expect(url).toMatch(/\/online\/[0-9a-f-]{36}$/);
  const path = new URL(url).pathname;

  // A third player can't take a seat.
  const cy = await signedIn(browser, names.cy, path);
  await expect(
    cy.getByText(/Discord challenge between two other players/),
  ).toBeVisible();

  // Both challenged players open the link and pick decks; the game starts.
  await ann.goto(path);
  await expect(ann.getByTestId("online-invited")).toHaveText(
    `${names.bo} invited you`,
  );
  await ann.getByTestId("online-deck").selectOption("official:ESD01");
  await ann.getByTestId("online-join").click();
  const bo = await signedIn(browser, names.bo, path);
  await expect(bo.getByTestId("online-invited")).toHaveText(
    `${names.ann} invited you`,
  );
  await bo.getByTestId("online-deck").selectOption("official:ESD02");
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
  await picker.getByTestId("online-pick-1").click();
  await expect(ann.getByTestId("board")).toBeVisible();
  await expect(bo.getByTestId("board")).toBeVisible();
});
