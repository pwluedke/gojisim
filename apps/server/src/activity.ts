/**
 * #601 spike (Paul, Dec 10): does GojiSim run as a Discord Activity? Off unless `GOJISIM_ACTIVITY=1`.
 * With it on, and the ChallengeBot app's client secret (`DISCORD_ACTIVITY_CLIENT_SECRET`), these
 * answer before the sign-in gate (an Activity's iframe carries no GojiSim cookie):
 *
 * - `GET /activity`: a check page. Its script (`/activity/client.js`, bundled by `build.mjs`) runs
 *   the Embedded App SDK's sign-in, then opens two sockets through Discord's proxy: a test socket
 *   here (`/activity/ws`) and head to head's own (`/socket.io`), and shows each step's result.
 * - `POST /activity/token`: trades the SDK's one-time code for an access token (Discord's OAuth2
 *   token endpoint, with the app's id and secret). Only the token goes back; nothing is logged but
 *   Discord's status.
 * - `POST /activity/report`: the page's results, one log line (no tokens, no names).
 * - `POST /activity/session` (#601 PR 1): trades the SDK's access token for a GojiSim session
 *   token, after the same Tester-role check as the site's sign-in. The token goes in
 *   `Authorization: Bearer` and head to head's handshake (`auth.token`); 403 for a non-tester.
 *
 * Discord's URL mappings (the developer portal, Activities): `/` to `<site>/activity`, and `/live`
 * to `<site>`, so the page's `/live/socket.io` reaches head to head.
 */
import { readFile } from "node:fs/promises";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { ServerResponse } from "node:http";
import { Server } from "socket.io";
import type { DatabaseSync } from "node:sqlite";
import {
  ACTIVITY_TOKEN_MS,
  activityTokenValue,
  avatarUrl,
  discordTester,
} from "./discordAuth.js";
import { readBody } from "./gate.js";
import { upsertDiscordPlayer } from "./players.js";
import { sameOrigin } from "./h2h/socket.js";

export interface ActivitySettings {
  /** The Activity's app (ChallengeBot): its id and client secret. */
  applicationId: string;
  clientSecret: string;
  /** The bundled page script; missing in dev and tests (then 404). */
  clientFile: string;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
  /** #601: Discord sign-in's database and server, for `/activity/session`; without it, 404. */
  session?: {
    db: DatabaseSync;
    secret: string;
    guildId: string;
    testerRoleId: string;
  };
  now?: () => number;
}

/** `GOJISIM_ACTIVITY=1` with an app id and the client secret, else `null` (the spike is off). */
export function activitySettings(
  env: Record<string, string | undefined>,
  applicationId: string | undefined,
  clientFile: string,
): ActivitySettings | null {
  if (env.GOJISIM_ACTIVITY?.trim() !== "1") return null;
  const clientSecret = env.DISCORD_ACTIVITY_CLIENT_SECRET?.trim();
  if (!applicationId || !clientSecret) return null;
  return { applicationId, clientSecret, clientFile };
}

/** Discord serves an Activity from `https://<app id>.discordsays.com`. */
export function activityOrigin(req: IncomingMessage, applicationId: string) {
  return (
    req.headers.origin === `https://${applicationId}.discordsays.com` ||
    sameOrigin(req)
  );
}

const page = (applicationId: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GojiSim Activity check</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; background: #1e1f22; color: #eee; margin: 16px; }
  li { margin: 4px 0; } .ok { color: #7ddc8a; } .fail { color: #ff8a80; } .wait { color: #aaa; }
</style>
</head>
<body data-client-id="${applicationId}">
<h1>GojiSim Activity check (#601)</h1>
<ol id="steps"><li class="wait">Starting…</li></ol>
<script type="module" src="client.js"></script>
</body>
</html>
`;

const json = (res: ServerResponse, status: number, body: object) => {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
};

export function createActivity(settings: ActivitySettings) {
  const {
    applicationId,
    clientSecret,
    clientFile,
    fetchImpl = fetch,
    log = (line: string) => console.log(line),
    session,
    now = Date.now,
  } = settings;

  const middleware = async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ): Promise<void> => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path === "/activity" || path === "/activity/") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-cache",
      });
      res.end(page(applicationId));
      return;
    }
    if (path === "/activity/client.js") {
      let script: string;
      try {
        script = await readFile(clientFile, "utf8");
      } catch {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("The Activity script isn't built.");
        return;
      }
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-cache",
      });
      res.end(script);
      return;
    }
    // #601 PR 2: the web app's Activity start needs the app's id (public; Discord shows it).
    if (path === "/activity/config" && req.method === "GET") {
      json(res, 200, { clientId: applicationId });
      return;
    }
    if (path === "/activity/token" && req.method === "POST") {
      let code: unknown;
      try {
        code = (JSON.parse(await readBody(req)) as { code?: unknown }).code;
      } catch {
        code = undefined;
      }
      if (typeof code !== "string" || !code || code.length > 512) {
        json(res, 400, { error: "no-code" });
        return;
      }
      const answer = await fetchImpl("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: applicationId,
          client_secret: clientSecret,
          grant_type: "authorization_code",
          code,
        }),
      });
      if (!answer.ok) {
        log(`GojiSim activity: token exchange refused (${answer.status})`);
        json(res, 502, { error: "exchange", status: answer.status });
        return;
      }
      const token = (await answer.json()) as { access_token?: unknown };
      if (typeof token.access_token !== "string") {
        json(res, 502, { error: "exchange" });
        return;
      }
      json(res, 200, { access_token: token.access_token });
      return;
    }
    if (path === "/activity/session" && req.method === "POST" && session) {
      let accessToken: unknown;
      try {
        accessToken = (
          JSON.parse(await readBody(req)) as { access_token?: unknown }
        ).access_token;
      } catch {
        accessToken = undefined;
      }
      if (
        typeof accessToken !== "string" ||
        !accessToken ||
        accessToken.length > 512
      ) {
        json(res, 400, { error: "no-token" });
        return;
      }
      const who = await discordTester(
        fetchImpl,
        accessToken,
        session.guildId,
        session.testerRoleId,
      );
      if (!who) {
        log("GojiSim activity: Discord didn't answer the session check");
        json(res, 502, { error: "discord" });
        return;
      }
      if (!who.tester) {
        json(res, 403, { error: "not-a-tester" });
        return;
      }
      const t = now();
      const player = upsertDiscordPlayer(
        session.db,
        {
          discordId: who.user.id,
          displayName: who.displayName,
          avatarUrl: avatarUrl(who.user.id, who.user.avatar),
        },
        t,
      );
      const expires = t + ACTIVITY_TOKEN_MS;
      json(res, 200, {
        token: activityTokenValue(session.secret, player.id, expires),
        expires,
        name: player.displayName,
      });
      return;
    }
    if (path === "/activity/report" && req.method === "POST") {
      let steps: unknown;
      try {
        steps = (JSON.parse(await readBody(req)) as { steps?: unknown }).steps;
      } catch {
        steps = undefined;
      }
      if (!Array.isArray(steps)) {
        json(res, 400, { error: "no-steps" });
        return;
      }
      const line = steps
        .slice(0, 12)
        .map((s: { step?: unknown; ok?: unknown; detail?: unknown }) =>
          [
            String(s.step).slice(0, 40),
            s.ok ? "ok" : "FAIL",
            String(s.detail ?? "").slice(0, 120),
          ].join(" "),
        )
        .join(" | ");
      log(`GojiSim activity check: ${line}`);
      json(res, 200, { ok: true });
      return;
    }
    next();
  };

  /** The test socket: answers a ping, for an origin of this site or the Activity's. */
  const attach = (server: HttpServer) => {
    const io = new Server(server, {
      path: "/activity/ws",
      serveClient: false,
      destroyUpgrade: false,
      allowRequest: (req, callback) =>
        callback(null, activityOrigin(req, applicationId)),
    });
    io.on("connection", (socket) => {
      socket.on("ping-check", (ack: unknown) => {
        if (typeof ack === "function")
          (ack as (a: object) => void)({
            pong: true,
            transport: socket.conn.transport.name,
          });
      });
    });
    return io;
  };

  return { middleware, attach };
}
