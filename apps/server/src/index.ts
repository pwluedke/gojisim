import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { adminIdsFrom, adminMiddleware, isAdminPath } from "./admin.js";
import { startDailyPost } from "./dailyPost.js";
import { decklogMiddleware } from "./decklog.js";
import { accountMiddleware } from "./accountData.js";
import { openDb } from "./db/db.js";
import {
  bearerOf,
  cookiePlayer,
  tokenPlayer,
  createDiscordGate,
  type DiscordAuthOptions,
  requestPlayer,
} from "./discordAuth.js";
import { createGate, readBody } from "./gate.js";
import {
  createInteractions,
  registerChallengeCommand,
} from "./discordInteractions.js";
import { createChallengeThreads, resultLine } from "./discordThreads.js";
import { SWEEP_MS, createVoiceTables } from "./discordTables.js";
import {
  gamesMiddleware,
  type SiteConfig,
  siteConfig,
  uploadsPerMinuteFrom,
} from "./games.js";
import { isResultsUploadPath, resultsMiddleware } from "./results.js";
import { classroomStore } from "./classroom.js";
import { isTestDecksUploadPath, testDecksMiddleware } from "./testDecks.js";
import { pullPrivateImages, pullPrivateSet } from "./privatePull.js";
import { createPrivateFeedback } from "./privateFeedback.js";
import { holdsUnlistedCard } from "./privateRecords.js";
import { privateSetMiddleware, privateSetOwnersFrom } from "./privateSet.js";
import { replayMiddleware } from "./h2h/replayRoute.js";
import { reporterDeck } from "./h2h/reportDeck.js";
import { attachH2h, type H2h } from "./h2h/socket.js";
import { playerById } from "./players.js";
import {
  type DisagreeChannels,
  disagreeChannelsFrom,
  reportPoster,
} from "./reports.js";
import { cardImages, webApp } from "./static.js";
import {
  activityOrigin,
  activitySettings,
  createActivity,
  type ActivitySettings,
} from "./activity.js";

export interface AppServerOptions {
  fetchImpl?: typeof fetch;
  /** Paul, Dec 11: `SLACK_DEV_WEBHOOK_URL`, for "a private-set report could not be delivered". */
  devWebhook?: string | undefined;
  /** Paul, Dec 11: send the undelivered in-dev reports in `private-records` at start (main only). */
  backfillPrivateFeedback?: boolean;
  /** #601 spike: the Discord Activity check (`GOJISIM_ACTIVITY=1`); off without it. */
  activity?: ActivitySettings | null | undefined;
  /**
   * #600: Discord's interactions endpoint (`/challenge`), with Discord sign-in only.
   * `DISCORD_PUBLIC_KEY` and `DISCORD_BOT_TOKEN` (plus the app's id, `discordApplicationId`);
   * without them `POST /api/discord/interactions` answers 404.
   */
  interactions?:
    | {
        publicKey: string;
        botToken: string;
        applicationId?: string | undefined;
        /** The Play link's site (`SITE_URL`); otherwise the request's own host. */
        siteUrl?: string | undefined;
      }
    | undefined;
  /**
   * Voice tables (Paul, Dec 20): a temporary voice channel per accepted challenge, with the
   * interactions' bot token. On in production unless `GOJISIM_VOICE_TABLES=0`; off in tests.
   */
  voiceTables?: boolean;
  /** The testers' password; without it there is no gate (local runs, e2e). */
  password?: string | undefined;
  /** Signs the session cookie; required with a password. */
  secret?: string | undefined;
  /** The built web app (`apps/web/dist`). */
  distDir?: string;
  /** The card images (`/cards/*`): the volume on Railway, `apps/web/public/cards` locally. */
  cardsDir?: string;
  /** Uploaded game records (M13b): the volume's `/data/records` on Railway. */
  recordsDir?: string;
  /**
   * M9a: saved head to head rooms (default: `h2h-rooms` next to the records folder, so
   * `/data/h2h-rooms` on Railway). Head to head needs Discord sign-in.
   */
  roomsDir?: string;
  /** The records folder's size cap in bytes (default 1 GB; tests set a small one). */
  maxRecordsBytes?: number;
  /** Uploads per IP per minute (default 30; Playwright raises it, #123). */
  uploadsPerMinute?: number;
  /** #136: the Discord staff #reports webhook (`DISCORD_REPORTS_WEBHOOK`); unset posts nothing. */
  reportsWebhook?: string | undefined;
  /** #146: the Slack #gojisim-reports webhook (`SLACK_REPORTS_WEBHOOK`); unset posts nothing there. */
  slackReportsWebhook?: string | undefined;
  /** #214: the community Discord #bugs and #bot-feedback webhooks; unset posts nothing there. */
  bugsWebhook?: string | undefined;
  botFeedbackWebhook?: string | undefined;
  /** #478 phase 3: the bot token and the deck channels a Disagree posts with; unset posts nothing. */
  disagreeToken?: string | undefined;
  disagreeChannels?: DisagreeChannels;
  /** The Discord posts' `fetch` (tests pass a fake webhook); defaults to `fetchImpl`. */
  reportsFetch?: typeof fetch;
  /**
   * #92: the commit `/healthz` reports (Railway's `RAILWAY_GIT_COMMIT_SHA`), or `null` when the
   * server doesn't know it (local runs).
   */
  commit?: string | null;
  /**
   * #150: Discord sign-in in place of the password (`GOJISIM_AUTH=discord`): the database and
   * the OAuth app. Without it, the password gate (or none) as before.
   */
  discord?: Omit<DiscordAuthOptions, "fetchImpl" | "now" | "secret">;
  /** The Discord sign-in's `fetch` (tests pass a fake Discord); defaults to `fetchImpl`. */
  discordFetch?: typeof fetch;
  /**
   * #235: the Discord ids of the admins (`ADMIN_DISCORD_IDS`), who see `/admin/players`; none
   * by default, and then the page and its API answer 404 for everyone.
   */
  admins?: ReadonlySet<string>;
  /** The Test Site switch (M13b, `GOJISIM_TEST_SITE`); on by default. */
  config?: SiteConfig;
  /** #340: the results page's data (`RESULTS_DIR`; default `results` next to the records folder). */
  resultsDir?: string;
  /** #340: `RESULTS_UPLOAD_TOKEN` for the `tools/bots` upload; unset turns uploads off. */
  resultsToken?: string | undefined;
  /** #359: the test decks (`TEST_DECKS_DIR`; default `test-decks` next to the records folder). */
  testDecksDir?: string;
  /** #359: `TEST_DECKS_UPLOAD_TOKEN` for `pnpm test-decks upload`; unset turns uploads off. */
  testDecksToken?: string | undefined;
  /** The private card set's checkout (`PRIVATE_SET_DIR`; default `private` at the repo root). */
  privateSetDir?: string;
  /** `PRIVATE_SET_OWNERS`: the accounts that get the private set; none by default. */
  privateSetOwners?: ReadonlySet<string>;
  now?: () => number;
}

const ROBOTS = "User-agent: *\nDisallow: /\n";

/** A request handler that may throw or reject. */
export type Handler = (req: IncomingMessage, res: ServerResponse) => unknown;

/**
 * Runs `handler` so that no error can stop the server: a throw or a rejection is logged and
 * answered with 500 if nothing was sent yet (otherwise the response is cut off), and the server
 * keeps serving. Node exits on an unhandled rejection, so every request goes through this.
 */
/**
 * #478 phase 4: what a head to head Advisor answer is posted as, like a Kaiju Classroom one: a
 * record of just that answer against one without it, so only it is new. `null` for a game with a
 * private-set card (Paul, Dec 11 and Dec 13: never a shared or public channel); its answer stays
 * in the game's record.
 */
export function adviceRecords(advice: {
  gameId: string;
  playerId: string;
  playerName: string;
  deckNames: Record<string, string>;
  decks: unknown[];
  entry: unknown;
}): { record: object; earlier: object; file: string } | null {
  if (holdsUnlistedCard({ decks: advice.decks })) return null;
  const { gameId, playerId, playerName, deckNames, entry } = advice;
  const base = { gameId, playerId, playerName, deckNames, h2h: true };
  return {
    record: { ...base, classroomAdvice: [entry] },
    earlier: { ...base, classroomAdvice: [] },
    file: `head to head game ${gameId} (in progress)`,
  };
}

export function safeHandler(
  handler: Handler,
  log: (error: unknown) => void = (error) =>
    console.error("Request failed:", error),
) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    const fail = (error: unknown) => {
      log(error);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        res.end("Something went wrong.");
      } else res.destroy();
    };
    try {
      Promise.resolve(handler(req, res)).catch(fail);
    } catch (error) {
      fail(error);
    }
  };
}

/**
 * The app server (deploy for testers): the built web app, its card images and
 * `GET /api/decklog/<code>`, `GET /api/config` and `POST /api/games` (M13b), behind the testers'
 * password when one is set. `robots.txt` and the
 * health route (`/healthz`) answer without it, and every response says `noindex`.
 */
export function createAppServer({
  fetchImpl = fetch,
  password,
  secret,
  distDir = fileURLToPath(new URL("../../web/dist/", import.meta.url)),
  cardsDir = fileURLToPath(new URL("../../web/public/cards/", import.meta.url)),
  recordsDir = "/data/records",
  roomsDir = join(dirname(recordsDir), "h2h-rooms"),
  resultsDir = join(dirname(recordsDir), "results"),
  resultsToken,
  testDecksDir = join(dirname(recordsDir), "test-decks"),
  testDecksToken,
  privateSetDir = fileURLToPath(new URL("../../../private/", import.meta.url)),
  privateSetOwners = new Set<string>(),
  maxRecordsBytes,
  uploadsPerMinute,
  reportsWebhook,
  slackReportsWebhook,
  bugsWebhook,
  botFeedbackWebhook,
  disagreeToken,
  disagreeChannels,
  reportsFetch,
  discord,
  discordFetch,
  config = { testSite: true },
  admins = new Set<string>(),
  commit = null,
  now,
  interactions,
  voiceTables = false,
  activity = null,
  devWebhook,
  backfillPrivateFeedback = false,
}: AppServerOptions = {}): Server {
  let privateFeedback: ReturnType<typeof createPrivateFeedback> | null = null;
  const activityCheck = activity
    ? createActivity({
        fetchImpl,
        ...activity,
        ...(discord && secret
          ? {
              session: {
                db: discord.db,
                secret,
                guildId: discord.guildId,
                testerRoleId: discord.testerRoleId,
              },
            }
          : {}),
        ...(now ? { now } : {}),
      })
    : null;
  if ((password || discord) && (!secret || secret.length < 32))
    throw new Error(
      "SESSION_SECRET must be set (32 characters or more) with GOJISIM_PASSWORD or Discord sign-in",
    );
  const gate =
    discord && secret
      ? createDiscordGate({
          ...discord,
          secret,
          fetchImpl: discordFetch ?? fetchImpl,
          admins,
          ...(now ? { now } : {}),
        })
      : password && secret
        ? createGate({ password, secret, ...(now ? { now } : {}) })
        : null;
  // M9a: head to head (Discord sign-in only), attached once the server exists.
  let h2h: H2h | null = null;
  const decklog = decklogMiddleware(fetchImpl);
  // #365: Kaiju Classroom's agreement, kept next to the results from each uploaded record.
  const classroom = classroomStore(resultsDir);
  const posted = reportPoster({
    webhook: reportsWebhook,
    slackWebhook: slackReportsWebhook,
    bugsWebhook,
    botFeedbackWebhook,
    botToken: disagreeToken,
    ...(disagreeChannels ? { disagreeChannels } : {}),
    // Paul, Nov 12: the reporter's Discord id in the Slack post, from the players table.
    ...(discord
      ? {
          discordIdOf: (id: string) =>
            playerById(discord.db, id)?.discordId ?? null,
        }
      : {}),
    // Paul, Nov 12: a head to head reporter's own deck, for the Slack post's deck lists.
    reporterDeckOf: (gameId, playerId) =>
      h2h
        ? reporterDeck(h2h.rooms, discord?.db, recordsDir, gameId, playerId)
        : Promise.resolve(null),
    fetchImpl: reportsFetch ?? fetchImpl,
  });
  // Paul, Dec 11: a game with an in-dev custom set's card: its reports go to that set's channel
  // only, in the set's private Discord channel (`privateFeedback.ts`), never the shared ones.
  const privateRecordsDir = join(dirname(recordsDir), "private-records");
  privateFeedback = createPrivateFeedback({
    privateSetDir,
    privateRecordsDir,
    botToken: interactions?.botToken,
    devWebhook,
    ...(discord
      ? {
          discordIdOf: (id: string) =>
            playerById(discord.db, id)?.discordId ?? null,
        }
      : {}),
    fetchImpl: reportsFetch ?? fetchImpl,
  });
  if (backfillPrivateFeedback)
    void privateFeedback
      .backfill()
      .then((n) => {
        if (n > 0)
          console.log(`GojiSim: sent ${n} earlier private-set report(s)`);
      })
      .catch(() => undefined);
  const games = gamesMiddleware({
    config,
    recordsDir,
    ...(maxRecordsBytes === undefined ? {} : { maxRecordsBytes }),
    ...(uploadsPerMinute === undefined ? {} : { uploadsPerMinute }),
    // #151: with Discord sign-in, uploads carry the player and are indexed per player.
    ...(discord ? { playerOf: requestPlayer, db: discord.db } : {}),
    isH2hGame: (id) => h2h?.isGame(id) ?? false,
    // The private card set's games: kept apart from the shared records.
    privateRecordsDir,
    isPrivateRecord: holdsUnlistedCard,
    onPrivateStored: (record, id) =>
      privateFeedback!.onPrivateStored(record, id),
    onStored: (record, earlier, file) =>
      Promise.all([
        posted(record, earlier, file),
        classroom.onStored(record, file),
      ]),
    ...(now ? { now } : {}),
  });
  // #152: My decks and Settings per player (404 without Discord sign-in).
  const account = accountMiddleware({
    db: discord?.db,
    playerOf: requestPlayer,
  });
  // M9c: Replay for finished head to head games (Discord sign-in only).
  const replay = discord
    ? replayMiddleware({ db: discord.db, recordsDir, playerOf: requestPlayer })
    : null;
  const admin = adminMiddleware({
    db: discord?.db,
    admins,
    playerOf: (req) =>
      discord && secret
        ? cookiePlayer(discord.db, secret, req, (now ?? Date.now)())
        : null,
    ...(now ? { now } : {}),
  });
  const cards = cardImages(cardsDir);
  const results = resultsMiddleware({ dir: resultsDir, token: resultsToken });
  const testDecks = testDecksMiddleware({
    dir: testDecksDir,
    token: testDecksToken,
  });
  const privateSet = privateSetMiddleware({
    dir: privateSetDir,
    owners: privateSetOwners,
  });
  const app = webApp(distDir);
  // #605: the challenge threads (with the bot token), told by head to head when games end.
  const tables =
    interactions && voiceTables
      ? createVoiceTables({
          botToken: interactions.botToken,
          // The Activity invite needs the Activity on (#601); else the plain channel link.
          ...(activityCheck && interactions.applicationId
            ? { applicationId: interactions.applicationId }
            : {}),
          fetchImpl: discordFetch ?? fetchImpl,
        })
      : null;
  if (tables) setInterval(() => void tables.sweep(), SWEEP_MS).unref();
  const threads = interactions
    ? createChallengeThreads({
        botToken: interactions.botToken,
        fetchImpl: discordFetch ?? fetchImpl,
        ...(tables ? { tables } : {}),
      })
    : null;
  // #600: made on the first call, once head to head is attached (it reserves the games).
  let interactionsHandler: ReturnType<typeof createInteractions> | null = null;
  const discordInteractions = async (
    req: IncomingMessage,
    res: ServerResponse,
  ) => {
    if (!interactions || !h2h) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST" });
      res.end();
      return;
    }
    let body: string;
    try {
      body = await readBody(req, 64 * 1024);
    } catch {
      res.writeHead(413);
      res.end();
      return;
    }
    const reserveIn = h2h;
    interactionsHandler ??= createInteractions({
      publicKey: interactions.publicKey,
      botToken: interactions.botToken,
      ...(interactions.applicationId
        ? { applicationId: interactions.applicationId }
        : {}),
      siteUrl:
        interactions.siteUrl?.replace(/\/$/, "") ??
        `https://${req.headers.host ?? "localhost"}`,
      reserve: (r) => reserveIn.reserve(r),
      ...(threads ? { threads } : {}),
      ...(activityCheck ? { activity: true } : {}),
      fetchImpl: discordFetch ?? fetchImpl,
      ...(now ? { now } : {}),
    });
    await interactionsHandler.middleware(req, res, body);
  };
  const server = createServer(
    safeHandler(async (req, res) => {
      // Testers only: nothing here is for search engines.
      res.setHeader("x-robots-tag", "noindex, nofollow");
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      if (path === "/robots.txt") {
        res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
        res.end(ROBOTS);
        return;
      }
      if (path === "/healthz") {
        res.writeHead(200, { "content-type": "application/json" });
        // #92: the deployed commit, so the smoke check knows Railway runs the pushed one.
        res.end(JSON.stringify({ status: "ok", commit }));
        return;
      }
      // #600: Discord calls this itself (signed, no session), so it runs before the gate.
      if (path === "/api/discord/interactions") {
        await discordInteractions(req, res);
        return;
      }
      // Each step says whether it passed the request on (its `next`), and is awaited, so its
      // errors reach `safeHandler`.
      const passes = async (
        step: (next: () => void) => unknown,
      ): Promise<boolean> => {
        let passed = false;
        await step(() => {
          passed = true;
        });
        return passed;
      };
      // #601 spike: an Activity's iframe has no GojiSim cookie, so its check runs before the gate.
      if (
        activityCheck &&
        path.startsWith("/activity") &&
        !(await passes((next) => activityCheck.middleware(req, res, next)))
      )
        return;
      // #601 PR 2: the play screen in Discord's frame. The frame's first load (Discord adds
      // `frame_id`) and the app's files (code, sounds, public card images; never `/api/`) load
      // without a session, since a page in the frame can't attach the token to them. Everything
      // with data stays behind the gate, which takes the Activity's token.
      if (
        activityCheck &&
        (req.method === "GET" || req.method === "HEAD") &&
        activityOpenPath(
          path,
          new URL(req.url ?? "/", "http://x").searchParams,
          String(req.headers["sec-fetch-dest"] ?? ""),
        )
      ) {
        if (path.startsWith("/cards/")) {
          if (await passes((next) => cards(req, res, next))) {
            res.writeHead(404);
            res.end();
          }
          return;
        }
        await app(req, res);
        return;
      }
      // #624 (Paul, Dec 11): signed-out visitors can run the tutorial. With Discord sign-in, the
      // `/tutorial` page and the app's files (code, sounds, public card images; never `/api/`)
      // load without a session. The page holds no data; everything with data stays behind the gate.
      if (
        discord &&
        (req.method === "GET" || req.method === "HEAD") &&
        tutorialOpenPath(path)
      ) {
        if (path.startsWith("/cards/")) {
          if (await passes((next) => cards(req, res, next))) {
            res.writeHead(404);
            res.end();
          }
          return;
        }
        await app(req, res);
        return;
      }
      // #235: the admin page and its API answer 404 to anyone but an admin, signed out too, so
      // they run before the sign-in gate (which would answer a signed-out visitor otherwise).
      if (isAdminPath(path) && !(await passes((next) => admin(req, res, next))))
        return;
      // #340: the script's upload carries its own token, not a session, so it runs before the gate.
      if (
        isResultsUploadPath(path) &&
        !(await passes((next) => results(req, res, next)))
      )
        return;
      // #359: the same for the test decks' upload.
      if (
        isTestDecksUploadPath(path) &&
        !(await passes((next) => testDecks(req, res, next)))
      )
        return;
      if (gate && !(await passes((next) => gate(req, res, next)))) return;
      // #150: without Discord sign-in there's no player (the Discord gate answers it itself).
      if (path === "/api/me") {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "no-accounts" }));
        return;
      }
      // #601 PR 3: the Activity opens the signed-in player's challenge game, if there is one.
      if (
        activityCheck &&
        path === "/api/activity/game" &&
        req.method === "GET"
      ) {
        const player = requestPlayer(req);
        const gameId =
          player?.discordId && h2h ? h2h.gameFor(player.discordId) : null;
        res.writeHead(player ? 200 : 401, {
          "content-type": "application/json",
          "cache-control": "no-store",
        });
        res.end(
          JSON.stringify(player ? { gameId } : { error: "not-signed-in" }),
        );
        return;
      }
      if (!(await passes((next) => account(req, res, next)))) return;
      if (!(await passes((next) => decklog(req, res, next)))) return;
      if (replay && !(await passes((next) => replay(req, res, next)))) return;
      if (!(await passes((next) => games(req, res, next)))) return;
      if (!(await passes((next) => classroom.middleware(req, res, next))))
        return;
      if (!(await passes((next) => results(req, res, next)))) return;
      if (!(await passes((next) => testDecks(req, res, next)))) return;
      // #601 (Paul, Dec 10): the private set stays out of the Activity for now.
      if (path.startsWith("/api/private-set") && bearerOf(req)) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "not-in-activity" }));
        return;
      }
      if (!(await passes((next) => privateSet(req, res, next)))) return;
      if (!(await passes((next) => cards(req, res, next)))) return;
      await app(req, res);
    }),
  );
  activityCheck?.attach(server);
  if (discord && secret)
    h2h = attachH2h(server, {
      db: discord.db,
      playerOf: (req) =>
        cookiePlayer(discord.db, secret, req, (now ?? Date.now)()),
      // #601: an Activity opens the socket from discordsays.com with its token.
      ...(activity
        ? {
            tokenPlayerOf: (token: string) =>
              tokenPlayer(discord.db, secret, token, (now ?? Date.now)()),
            allowOrigin: (req: IncomingMessage) =>
              activityOrigin(req, activity.applicationId),
          }
        : {}),
      roomsDir,
      recordsDir,
      ...(now ? { now } : {}),
      // #478 phase 4: a head to head Advisor answer is posted like a Kaiju Classroom one: a
      // record of just that answer against one without it, so only it is new.
      onAdvice: (advice) => {
        const post = adviceRecords(advice);
        if (post) void posted(post.record, post.earlier, post.file);
      },
      ...(threads
        ? {
            onGameEnded: (gameId, result) =>
              void threads.ended(gameId, resultLine(result)),
            onGameDropped: (gameId) => void threads.dropped(gameId),
          }
        : {}),
    });
  return server;
}

/**
 * #600: the Discord app `/challenge` belongs to: `DISCORD_APPLICATION_ID` (the ChallengeBot app,
 * Paul, Dec 10), else the sign-in app's `DISCORD_CLIENT_ID`. The bot token, the public key and this
 * id must all be one app's; sign-in keeps its own app.
 */
/**
 * #601 PR 2: what loads without a session while the Activity is on: the frame's first page
 * (Discord's `frame_id`), and files with an extension outside `/api/`, `/activity/` and the
 * private set (code, styles, fonts, sounds, public card images).
 */
export function activityOpenPath(
  path: string,
  query: URLSearchParams,
  /** The request's `Sec-Fetch-Dest`: `iframe` for a page loaded in a frame (Discord's). */
  dest?: string,
): boolean {
  if (path === "/" && query.has("frame_id")) return true;
  if (
    path.startsWith("/api/") ||
    path.startsWith("/activity") ||
    path.startsWith("/auth/") ||
    path.includes("..")
  )
    return false;
  if (/\.[a-z0-9]+$/i.test(path)) return true;
  // #601 PR 3: a page loaded inside a frame (the Activity moving from Play online to a game)
  // gets the app's shell, which holds no data; the app then uses its token.
  return dest === "iframe";
}

/**
 * #624: what a signed-out visitor may load for the tutorial: the `/tutorial` page itself and the
 * app's files (a path with an extension), never the API, sign-in or Activity routes.
 */
export function tutorialOpenPath(path: string): boolean {
  if (path === "/tutorial" || path === "/tutorial/") return true;
  if (
    path.startsWith("/api/") ||
    path.startsWith("/activity") ||
    path.startsWith("/auth/") ||
    path.includes("..")
  )
    return false;
  return /\.[a-z0-9]+$/i.test(path);
}

export function discordApplicationId(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  return (
    env.DISCORD_APPLICATION_ID?.trim() ||
    env.DISCORD_CLIENT_ID?.trim() ||
    undefined
  );
}

/**
 * The warning to log at startup, if any: on Railway (`RAILWAY_ENVIRONMENT` is set) with no
 * password, the site is open to anyone, which must be obvious in the deploy log.
 */
export function openSiteWarning(
  env: Record<string, string | undefined>,
): string | null {
  return env.RAILWAY_ENVIRONMENT &&
    !env.GOJISIM_PASSWORD &&
    authMode(env) !== "discord"
    ? "WARNING: no password gate, the site is open to anyone. Set GOJISIM_PASSWORD and SESSION_SECRET (docs/deploy.md)."
    : null;
}

/** `GOJISIM_AUTH` (#150): `discord` for Discord sign-in; anything else keeps the password gate. */
export function authMode(
  env: Record<string, string | undefined>,
): "password" | "discord" {
  return env.GOJISIM_AUTH?.trim().toLowerCase() === "discord"
    ? "discord"
    : "password";
}

/**
 * The Discord sign-in settings from the environment (#150), or an error naming what's missing.
 * The server refuses to start with `GOJISIM_AUTH=discord` and any of them unset.
 */
export function discordSettings(env: Record<string, string | undefined>):
  | {
      ok: true;
      settings: Omit<NonNullable<AppServerOptions["discord"]>, "db">;
      dbFile: string;
    }
  | { ok: false; missing: string[] } {
  const need = [
    "DISCORD_CLIENT_ID",
    "DISCORD_CLIENT_SECRET",
    "DISCORD_GUILD_ID",
    "DISCORD_TESTER_ROLE_ID",
  ] as const;
  const missing = need.filter((name) => !env[name]?.trim());
  if (missing.length > 0) return { ok: false, missing };
  return {
    ok: true,
    settings: {
      clientId: env.DISCORD_CLIENT_ID?.trim() ?? "",
      clientSecret: env.DISCORD_CLIENT_SECRET?.trim() ?? "",
      guildId: env.DISCORD_GUILD_ID?.trim() ?? "",
      testerRoleId: env.DISCORD_TESTER_ROLE_ID?.trim() ?? "",
      redirectUri:
        env.DISCORD_REDIRECT_URI?.trim() ||
        "https://gojisim.somanygames.app/auth/discord/callback",
      smokeToken: env.SMOKE_LOGIN_TOKEN?.trim() || undefined,
    },
    dbFile: env.GOJISIM_DB?.trim() || "/data/gojisim.db",
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const port = Number(process.env.PORT ?? 3000);
  const warning = openSiteWarning(process.env);
  if (warning) console.warn(warning);
  let discord: AppServerOptions["discord"];
  if (authMode(process.env) === "discord") {
    const found = discordSettings(process.env);
    if (!found.ok)
      throw new Error(
        `GOJISIM_AUTH=discord needs ${found.missing.join(", ")} (docs/deploy.md).`,
      );
    // Migrations run here, after a backup; a failure stops the start (Railway keeps the old deploy).
    discord = { ...found.settings, db: openDb(resolve(found.dbFile)) };
  }
  // The private card set's files, from its private repo (a no-op without the token).
  const privateSetDir = process.env.PRIVATE_SET_DIR
    ? resolve(process.env.PRIVATE_SET_DIR)
    : fileURLToPath(new URL("../../../private/", import.meta.url));
  const privatePull = {
    token: process.env.GOJISIM_PRIVATE_TOKEN?.trim() || undefined,
    repo:
      process.env.GOJISIM_PRIVATE_REPO?.trim() || "pwluedke/gojisim-private",
    dir: privateSetDir,
  };
  await pullPrivateSet(privatePull);
  // Its pictures in the background: the server starts without waiting for them.
  void pullPrivateImages(privatePull);
  createAppServer({
    ...(discord ? { discord } : {}),
    password: process.env.GOJISIM_PASSWORD || undefined,
    secret: process.env.SESSION_SECRET || undefined,
    ...(process.env.CARDS_DIR
      ? { cardsDir: resolve(process.env.CARDS_DIR) }
      : {}),
    recordsDir: resolve(process.env.RECORDS_DIR ?? "/data/records"),
    uploadsPerMinute: uploadsPerMinuteFrom(process.env),
    reportsWebhook: process.env.DISCORD_REPORTS_WEBHOOK,
    slackReportsWebhook: process.env.SLACK_REPORTS_WEBHOOK,
    bugsWebhook: process.env.DISCORD_BUGS_WEBHOOK,
    botFeedbackWebhook: process.env.DISCORD_BOT_FEEDBACK_WEBHOOK,
    disagreeToken: process.env.DISCORD_BOT_TOKEN,
    disagreeChannels: disagreeChannelsFrom(process.env),
    commit: process.env.RAILWAY_GIT_COMMIT_SHA || null,
    config: siteConfig(process.env),
    admins: adminIdsFrom(process.env),
    ...(process.env.RESULTS_DIR
      ? { resultsDir: resolve(process.env.RESULTS_DIR) }
      : {}),
    resultsToken: process.env.RESULTS_UPLOAD_TOKEN?.trim() || undefined,
    ...(process.env.TEST_DECKS_DIR
      ? { testDecksDir: resolve(process.env.TEST_DECKS_DIR) }
      : {}),
    testDecksToken: process.env.TEST_DECKS_UPLOAD_TOKEN?.trim() || undefined,
    privateSetDir,
    privateSetOwners: privateSetOwnersFrom(process.env),
    interactions:
      process.env.DISCORD_PUBLIC_KEY?.trim() &&
      process.env.DISCORD_BOT_TOKEN?.trim()
        ? {
            publicKey: process.env.DISCORD_PUBLIC_KEY.trim(),
            botToken: process.env.DISCORD_BOT_TOKEN.trim(),
            applicationId: discordApplicationId(),
            siteUrl: process.env.SITE_URL?.trim() || undefined,
          }
        : undefined,
    devWebhook: process.env.SLACK_DEV_WEBHOOK_URL?.trim() || undefined,
    voiceTables: process.env.GOJISIM_VOICE_TABLES?.trim() !== "0",
    backfillPrivateFeedback: true,
    activity: activitySettings(
      process.env,
      discordApplicationId(),
      fileURLToPath(new URL("./activity-client.js", import.meta.url)),
    ),
  }).listen(port, () => {
    console.log(
      `GojiSim server listening on http://localhost:${port}${discord ? " (Discord sign-in on)" : process.env.GOJISIM_PASSWORD ? " (password gate on)" : ""}`,
    );
    // Again after the listening line, so it is next to the last line the deploy check reads.
    if (warning) console.warn(warning);
  });
  // #600: `/challenge` registered (or updated) on each start: one idempotent PUT, best effort.
  const botToken = process.env.DISCORD_BOT_TOKEN?.trim();
  const applicationId = discordApplicationId();
  if (
    discord &&
    botToken &&
    applicationId &&
    process.env.DISCORD_PUBLIC_KEY?.trim()
  )
    registerChallengeCommand({
      applicationId,
      botToken,
      // #601: with the Activity check on, its launch command too.
      activity: process.env.GOJISIM_ACTIVITY?.trim() === "1",
    })
      .then((r) =>
        console.log(
          r.ok
            ? "GojiSim: Discord commands registered"
            : `GojiSim: registering Discord commands failed (${r.status})`,
        ),
      )
      .catch((error: unknown) =>
        console.warn(
          `GojiSim: registering /challenge failed: ${String(error)}`,
        ),
      );
  // #235: the daily players post to #gojisim-dev (Discord sign-in only; skipped without a webhook).
  if (discord)
    startDailyPost({
      db: discord.db,
      webhook: process.env.SLACK_DEV_WEBHOOK_URL?.trim() || undefined,
    });
}
