import type { Server as HttpServer } from "node:http";
import type { DevAccounts } from "../devAccounts.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createInteractions } from "../discordInteractions.js";
import { readBody } from "../gate.js";
import { replayMiddleware } from "./replayRoute.js";
import { attachH2h, type H2h } from "./socket.js";

/*
 * Head to head in the Vite dev server (M9b, local work and the e2e tests): the same rooms and
 * socket on the dev server's port, with the dev accounts (#279: the dev sign-in's players and the
 * database My games reads, `devAccounts.ts`). `vite.config.ts` loads it in `configureServer`, which a build never
 * runs; the deployed server attaches `socket.ts` itself with Discord sign-in.
 */
export function attachDevH2h(
  server: HttpServer,
  {
    accounts,
    roomsDir,
    recordsDir,
    claimAfterMs,
    interactionsKey,
  }: {
    accounts: DevAccounts;
    roomsDir: string;
    recordsDir: string;
    /** Playwright shortens the claim time (`H2H_CLAIM_MS`). */
    claimAfterMs?: number | undefined;
    /**
     * #600: Discord's interactions endpoint on the dev server, for the e2e test's signed
     * requests (`DISCORD_PUBLIC_KEY`, a test key). Without it the route isn't there.
     */
    interactionsKey?: string | undefined;
  },
): {
  h2h: H2h;
  /** M9c: Replay of finished games, for the dev server's middlewares. */
  replay: ReturnType<typeof replayMiddleware>;
  /** #600: `POST /api/discord/interactions`, with `interactionsKey` only. */
  interactions: (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ) => void;
} {
  const { db } = accounts;
  const h2h = attachH2h(server, {
    db,
    playerOf: accounts.playerOf,
    roomsDir,
    recordsDir,
    ...(claimAfterMs ? { claimAfterMs } : {}),
  });
  const replay = replayMiddleware({
    db,
    recordsDir,
    playerOf: (req) => {
      const player = accounts.playerOf(req);
      return player ? { id: player.id } : null;
    },
  });
  let handler: ReturnType<typeof createInteractions> | null = null;
  const interactions = (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path !== "/api/discord/interactions" || !interactionsKey) {
      next();
      return;
    }
    handler ??= createInteractions({
      publicKey: interactionsKey,
      siteUrl: `http://${req.headers.host ?? "localhost"}`,
      reserve: (r) => h2h.reserve(r),
    });
    const h = handler;
    readBody(req, 64 * 1024)
      .then((body) => h.middleware(req, res, body))
      .catch(() => {
        res.writeHead(400);
        res.end();
      });
  };
  return { h2h, replay, interactions };
}
