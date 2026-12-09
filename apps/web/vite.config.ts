import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { decklogMiddleware } from "../server/src/decklog.js";
import {
  gamesMiddleware,
  siteConfig,
  uploadsPerMinuteFrom,
} from "../server/src/games.js";
import { join } from "node:path";
import { classroomStore } from "../server/src/classroom.js";
import { devAccounts, type DevAccounts } from "../server/src/devAccounts.js";
import { devDeckResults } from "./devDeckResults";
import { devPlayerOf, devSignIn } from "./devSignIn";
import { botVersion } from "./botVersion";

/** The dev server's records folder (Playwright sets `RECORDS_DIR`). */
const recordsDir = () =>
  process.env["RECORDS_DIR"] ??
  new URL("../../records", import.meta.url).pathname;

/**
 * #279: the dev accounts, made once when the dev server starts (a build never calls this): the
 * dev sign-in's players and one database for My games and head to head, next to the records.
 */
let accounts: DevAccounts | null = null;

/** Paul, Nov 9: the bot results next to a deck tagged Meta, from the local `bot-reports/`. */
const deckResults = () => {
  const root = new URL("../..", import.meta.url).pathname;
  return devDeckResults(
    process.env["GOJISIM_BOT_REPORTS"] ?? join(root, "bot-reports"),
    root,
  );
};
const devAccountsOnce = () =>
  (accounts ??= devAccounts(devPlayerOf, recordsDir()));

export default defineConfig({
  // The bot version saved in records (`BOT_VERSION`), from the commit (`botVersion.ts`).
  define: { __BOT_VERSION__: JSON.stringify(botVersion()) },
  plugins: [
    react(),
    {
      // Decklog import: the dev server answers `GET /api/decklog/<code>` with the same route
      // `apps/server` serves (Decklog has no CORS headers, so the browser can't fetch it).
      name: "gojisim-decklog",
      configureServer(server) {
        server.middlewares.use(decklogMiddleware());
      },
      // #564: the e2e specs run against the built app (`vite preview`), with the same routes.
      configurePreviewServer(server) {
        server.middlewares.use(decklogMiddleware());
      },
    },
    {
      // #150: the dev sign-in, in the dev server only (a build never runs `configureServer`);
      // the deployed server has no such route.
      name: "gojisim-dev-sign-in",
      configureServer(server) {
        server.middlewares.use(devSignIn());
      },
      configurePreviewServer(server) {
        server.middlewares.use(devSignIn());
      },
    },
    {
      // Paul, Nov 9: the bot results next to a deck tagged Meta, from the local `bot-reports/`,
      // in the dev server only (Paul's Mac); the deployed server has no such route.
      name: "gojisim-dev-deck-results",
      configureServer(server) {
        server.middlewares.use(deckResults());
      },
      configurePreviewServer(server) {
        server.middlewares.use(deckResults());
      },
    },
    {
      // M9b: head to head on the dev server's port (before the game collection, whose
      // `/api/games/` routes would answer M9c's replay route first), with the dev sign-in's players. The room
      // module loads through Vite (it imports the engine's TypeScript source) once the server is
      // up; rooms go to a gitignored folder (Playwright sets `H2H_ROOMS_DIR`), records with the
      // uploads.
      name: "gojisim-h2h",
      configureServer(server) {
        const http = server.httpServer;
        if (!http) return;
        h2hRoutes(
          http as import("node:http").Server,
          (m) => server.middlewares.use(m),
          () =>
            server.ssrLoadModule(
              new URL("../server/src/h2h/dev.ts", import.meta.url).pathname,
            ) as Promise<H2hModule>,
        );
      },
      // #564: the built app's preview server has no module loader of its own, so a server-only
      // Vite (no app, no HMR) loads the room module, as the dev server does.
      configurePreviewServer(server) {
        h2hRoutes(
          server.httpServer as import("node:http").Server,
          (m) => server.middlewares.use(m),
          () =>
            ssrOnly(
              new URL("../server/src/h2h/dev.ts", import.meta.url).pathname,
            ),
        );
      },
    },
    {
      // Game collection (M13b): `GET /api/config` and `POST /api/games`, as `apps/server` serves
      // them. Uploads go to the repository's gitignored `records/` (Playwright sets
      // `RECORDS_DIR`); `GOJISIM_TEST_SITE=off` turns the Test Site off here too. #279: with the
      // dev sign-in's player and the dev accounts' database, so My games (`GET /api/games/mine`,
      // `GET /api/games/<id>`) works for a dev sign-in as it does on the server.
      name: "gojisim-games",
      configureServer(server) {
        for (const m of gamesRoutes()) server.middlewares.use(m);
      },
      configurePreviewServer(server) {
        for (const m of gamesRoutes()) server.middlewares.use(m);
      },
    },
  ],
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
  },
});

type H2hModule = typeof import("../server/src/h2h/dev.js");

/**
 * #564: loads a server module that imports the engine's TypeScript source (extensionless
 * imports Node can't load) for the preview server, through a Vite with no app and no HMR.
 */
async function ssrOnly(path: string): Promise<H2hModule> {
  const { createServer } = await import("vite");
  const vite = await createServer({
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  return (await vite.ssrLoadModule(path)) as H2hModule;
}
type Middleware = (
  req: import("node:http").IncomingMessage,
  res: import("node:http").ServerResponse,
  next: (err?: unknown) => void,
) => void;

/**
 * M9b: head to head on the server's port, with the dev sign-in's players; rooms go to a
 * gitignored folder (Playwright sets `H2H_ROOMS_DIR`), records with the uploads. M9c: Replay of
 * finished online games, once the module has loaded. #600: Discord's interactions endpoint with a
 * test key (`DISCORD_PUBLIC_KEY`, e2e only).
 */
function h2hRoutes(
  http: import("node:http").Server,
  use: (m: Middleware) => void,
  load: () => Promise<H2hModule>,
) {
  const root = new URL("../..", import.meta.url).pathname;
  let attached: ReturnType<H2hModule["attachDevH2h"]> | null = null;
  use((req, res, next) => {
    if (attached) void attached.replay(req, res, next);
    else next();
  });
  // #600: Discord's interactions endpoint, for the e2e test's signed challenges.
  use((req, res, next) => {
    if (attached) attached.interactions(req, res, next);
    else next();
  });
  const attach = () =>
    void load().then((mod) => {
      attached = mod.attachDevH2h(http, {
        accounts: devAccountsOnce(),
        roomsDir: process.env["H2H_ROOMS_DIR"] ?? join(root, "records-rooms"),
        recordsDir: recordsDir(),
        claimAfterMs: Number(process.env["H2H_CLAIM_MS"] ?? 0) || undefined,
        interactionsKey: process.env["DISCORD_PUBLIC_KEY"] || undefined,
      });
    });
  if (http.listening) attach();
  else http.once("listening", attach);
}

/** Game collection's routes (M13b, #279, #365), for the dev and the preview server. */
function gamesRoutes() {
  const { db, playerOf } = devAccountsOnce();
  // #365: Kaiju Classroom's agreement for `/results`, as `apps/server` keeps it (next to
  // the records here; Playwright's records folder in e2e).
  const classroom = classroomStore(
    process.env["RESULTS_DIR"] ?? join(recordsDir(), "results"),
  );
  return [
    classroom.middleware,
    gamesMiddleware({
      onStored: (record, _earlier, file) => classroom.onStored(record, file),
      config: siteConfig(process.env),
      recordsDir: recordsDir(),
      uploadsPerMinute: uploadsPerMinuteFrom(process.env),
      playerOf,
      db,
    }),
  ];
}
