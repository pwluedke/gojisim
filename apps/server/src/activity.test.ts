import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { io as connect } from "socket.io-client";
import { activitySettings } from "./activity";
import { createAppServer } from "./index";

const APP = "1580602880635838638";
const dir = mkdtempSync(join(tmpdir(), "activity-"));
const clientFile = join(dir, "activity-client.js");
writeFileSync(clientFile, "console.log('check');");

let close: (() => void) | null = null;
afterEach(() => {
  close?.();
  close = null;
});

async function start(fetchImpl: typeof fetch = vi.fn() as never) {
  const log = vi.fn();
  const server = createAppServer({
    distDir: dir,
    cardsDir: dir,
    fetchImpl,
    activity: {
      applicationId: APP,
      clientSecret: "secret",
      clientFile,
      log,
    },
  });
  await new Promise<void>((r) => server.listen(0, r));
  close = () => server.close();
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  return { base, log };
}

describe("#601 spike: the Discord Activity check", () => {
  it("is off without GOJISIM_ACTIVITY=1, or without the app's secret", () => {
    expect(activitySettings({}, APP, clientFile)).toBeNull();
    expect(
      activitySettings({ GOJISIM_ACTIVITY: "1" }, APP, clientFile),
    ).toBeNull();
    expect(
      activitySettings(
        { GOJISIM_ACTIVITY: "1", DISCORD_ACTIVITY_CLIENT_SECRET: "s" },
        undefined,
        clientFile,
      ),
    ).toBeNull();
    expect(
      activitySettings(
        { GOJISIM_ACTIVITY: "1", DISCORD_ACTIVITY_CLIENT_SECRET: "s" },
        APP,
        clientFile,
      ),
    ).toMatchObject({ applicationId: APP, clientSecret: "s" });
  });

  it("serves the check page and its script, with the app's id", async () => {
    const { base } = await start();
    const page = await fetch(`${base}/activity/`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain(`data-client-id="${APP}"`);
    const script = await fetch(`${base}/activity/client.js`);
    expect(await script.text()).toContain("check");
  });

  it("trades the SDK's code for an access token, sending only the token back", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        access_token: "tok",
        refresh_token: "r",
        scope: "identify",
      }),
    );
    const { base } = await start(fetchImpl as never);
    const res = await fetch(`${base}/activity/token`, {
      method: "POST",
      body: JSON.stringify({ code: "abc" }),
    });
    expect(await res.json()).toEqual({ access_token: "tok" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://discord.com/api/oauth2/token");
    const form = new URLSearchParams(String(init.body));
    expect(form.get("client_id")).toBe(APP);
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code")).toBe("abc");
  });

  it("answers 400 without a code, and 502 with Discord's status when it refuses", async () => {
    const fetchImpl = vi.fn(async () => new Response("no", { status: 401 }));
    const { base, log } = await start(fetchImpl as never);
    expect(
      (await fetch(`${base}/activity/token`, { method: "POST", body: "{}" }))
        .status,
    ).toBe(400);
    const res = await fetch(`${base}/activity/token`, {
      method: "POST",
      body: JSON.stringify({ code: "abc" }),
    });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "exchange", status: 401 });
    expect(log).toHaveBeenCalledWith(
      "GojiSim activity: token exchange refused (401)",
    );
  });

  it("logs the page's report as one line", async () => {
    const { base, log } = await start();
    await fetch(`${base}/activity/report`, {
      method: "POST",
      body: JSON.stringify({
        steps: [
          { step: "SDK ready", ok: true, detail: "platform desktop" },
          { step: "Test socket", ok: false, detail: "timeout" },
        ],
      }),
    });
    expect(log).toHaveBeenCalledWith(
      "GojiSim activity check: SDK ready ok platform desktop | Test socket FAIL timeout",
    );
  });

  it("the test socket answers a ping from the Activity's origin, and refuses another site", async () => {
    const { base } = await start();
    const ping = (origin: string) =>
      new Promise<string>((done) => {
        const socket = connect(base, {
          path: "/activity/ws",
          transports: ["websocket"],
          reconnection: false,
          extraHeaders: { origin },
        });
        socket.on("connect", () =>
          socket.emit("ping-check", (a: { transport: string }) => {
            socket.close();
            done(a.transport);
          }),
        );
        socket.on("connect_error", () => {
          socket.close();
          done("refused");
        });
      });
    expect(await ping(`https://${APP}.discordsays.com`)).toBe("websocket");
    expect(await ping("https://example.com")).toBe("refused");
  });

  it("is not there when off: /activity is the web app's route", async () => {
    const server = createAppServer({ distDir: dir, cardsDir: dir });
    writeFileSync(join(dir, "index.html"), "<p>app</p>");
    await new Promise<void>((r) => server.listen(0, r));
    close = () => server.close();
    const base = `http://localhost:${(server.address() as AddressInfo).port}`;
    expect(await (await fetch(`${base}/activity/`)).text()).toBe("<p>app</p>");
    expect(
      (await fetch(`${base}/activity/token`, { method: "POST", body: "{}" }))
        .status,
    ).not.toBe(200);
  });
});

describe("#601 PR 1: an Activity's GojiSim session", () => {
  const SECRET = "s".repeat(40);
  const NOW = Date.UTC(2026, 11, 10, 22);

  /** Discord's answers: the user, and their roles in the GojiSim server. */
  const discordApi = (roles: string[]) =>
    vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.endsWith("/users/@me"))
        return Response.json({
          id: "111",
          username: "paul",
          global_name: "Paul",
          avatar: null,
        });
      if (u.endsWith("/users/@me/guilds/g/member"))
        return Response.json({ roles });
      return new Response("?", { status: 404 });
    });

  async function startSignedIn(fetchImpl: typeof fetch) {
    const { openDb } = await import("./db/db.js");
    const db = openDb(":memory:", { log: () => {} });
    const server = createAppServer({
      distDir: dir,
      cardsDir: dir,
      recordsDir: join(dir, "records"),
      secret: SECRET,
      fetchImpl,
      discordFetch: fetchImpl,
      discord: {
        db,
        clientId: "c",
        clientSecret: "s",
        guildId: "g",
        testerRoleId: "tester",
        redirectUri: "https://x/cb",
      },
      now: () => NOW,
      activity: {
        applicationId: APP,
        clientSecret: "secret",
        clientFile,
        log: () => {},
      },
    });
    await new Promise<void>((r) => server.listen(0, r));
    close = () => server.close();
    return `http://localhost:${(server.address() as AddressInfo).port}`;
  }

  const session = (base: string) =>
    fetch(`${base}/activity/session`, {
      method: "POST",
      body: JSON.stringify({ access_token: "discord-token" }),
    });

  it("a tester gets a token that the sign-in gate accepts as a Bearer (no cookie)", async () => {
    const base = await startSignedIn(discordApi(["tester"]) as never);
    const res = await session(base);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; name: string };
    expect(body.name).toBe("Paul");
    const me = await fetch(`${base}/api/me`, {
      headers: { authorization: `Bearer ${body.token}` },
    });
    expect(me.status).toBe(200);
    expect(((await me.json()) as { name: string }).name).toBe("Paul");
    // Without it, the gate turns the API call away.
    expect((await fetch(`${base}/api/me`)).status).toBe(401);
    expect(
      (
        await fetch(`${base}/api/me`, {
          headers: { authorization: `Bearer ${body.token}x` },
        })
      ).status,
    ).toBe(401);
  });

  it("someone without the Tester role gets 403 and no token", async () => {
    const base = await startSignedIn(discordApi([]) as never);
    const res = await session(base);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "not-a-tester" });
  });

  it("head to head takes the token on the handshake from the Activity's origin", async () => {
    const base = await startSignedIn(discordApi(["tester"]) as never);
    const { token } = (await (await session(base)).json()) as {
      token: string;
    };
    const handshake = (auth: object, origin: string) =>
      new Promise<string>((done) => {
        const socket = connect(base, {
          path: "/socket.io",
          transports: ["websocket"],
          reconnection: false,
          auth,
          extraHeaders: { origin },
        });
        socket.on("connect", () => {
          socket.close();
          done("connected");
        });
        socket.on("connect_error", (e) => {
          socket.close();
          done(e.message);
        });
      });
    const activity = `https://${APP}.discordsays.com`;
    expect(await handshake({ token }, activity)).toBe("connected");
    expect(await handshake({}, activity)).toBe("not-signed-in");
    expect(await handshake({ token }, "https://example.com")).not.toBe(
      "connected",
    );
  });
});

describe("#601 PR 2: the play screen in Discord's frame", () => {
  it("opens the frame's first load and the app's files, never the API or the private set", async () => {
    const { activityOpenPath } = await import("./index");
    const q = (s: string) => new URLSearchParams(s);
    expect(activityOpenPath("/", q("frame_id=f&instance_id=i"))).toBe(true);
    expect(activityOpenPath("/", q(""))).toBe(false);
    expect(activityOpenPath("/assets/index-abc.js", q(""))).toBe(true);
    expect(activityOpenPath("/cards/EBP01-004.webp", q(""))).toBe(true);
    expect(activityOpenPath("/sounds/click.mp3", q(""))).toBe(true);
    expect(activityOpenPath("/api/me", q(""))).toBe(false);
    expect(activityOpenPath("/api/private-set/image/X-1.webp", q(""))).toBe(
      false,
    );
    expect(activityOpenPath("/online", q(""))).toBe(false);
    expect(activityOpenPath("/activity/client.js", q(""))).toBe(false);
    // #601 PR 3: a page loaded inside a frame gets the app's shell; outside a frame, the gate.
    expect(activityOpenPath("/online/abc", q(""), "iframe")).toBe(true);
    expect(activityOpenPath("/online/abc", q(""), "document")).toBe(false);
    expect(activityOpenPath("/api/me", q(""), "iframe")).toBe(false);
  });

  it("with sign-in on: files load without a session (#624: with the Activity off too, for the tutorial); the frame's page only while it's on; the private set refuses the token", async () => {
    const { openDb } = await import("./db/db.js");
    const { activityTokenValue } = await import("./discordAuth.js");
    const { upsertDiscordPlayer } = await import("./players.js");
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "assets", "app.js"), "app");
    writeFileSync(join(dir, "index.html"), "<p>app</p>");
    const SECRET = "s".repeat(40);
    const NOW = Date.UTC(2026, 11, 10, 22);
    const start = async (on: boolean) => {
      const db = openDb(":memory:", { log: () => {} });
      const server = createAppServer({
        distDir: dir,
        cardsDir: dir,
        recordsDir: join(dir, "records"),
        secret: SECRET,
        discord: {
          db,
          clientId: "c",
          clientSecret: "s",
          guildId: "g",
          testerRoleId: "t",
          redirectUri: "https://x/cb",
        },
        now: () => NOW,
        ...(on
          ? {
              activity: {
                applicationId: APP,
                clientSecret: "secret",
                clientFile,
                log: () => {},
              },
            }
          : {}),
      });
      await new Promise<void>((r) => server.listen(0, r));
      const prev = close;
      close = () => {
        prev?.();
        server.close();
      };
      return {
        base: `http://localhost:${(server.address() as AddressInfo).port}`,
        db,
      };
    };
    const off = await start(false);
    // #624 (Dec 11): the signed-out tutorial needs the app's files, so they load with the
    // Activity off too; the frame's page doesn't.
    expect(await (await fetch(`${off.base}/assets/app.js`)).text()).toBe("app");
    expect(
      (
        await fetch(`${off.base}/?frame_id=f&instance_id=i`, {
          redirect: "manual",
        })
      ).status,
    ).toBe(303);
    const on = await start(true);
    expect(await (await fetch(`${on.base}/assets/app.js`)).text()).toBe("app");
    expect(
      await (await fetch(`${on.base}/?frame_id=f&instance_id=i`)).text(),
    ).toBe("<p>app</p>");
    expect((await fetch(`${on.base}/api/me`)).status).toBe(401);
    expect(await (await fetch(`${on.base}/activity/config`)).json()).toEqual({
      clientId: APP,
    });
    const player = upsertDiscordPlayer(
      on.db,
      { discordId: "111", displayName: "Paul", avatarUrl: null },
      NOW,
    );
    const token = activityTokenValue(SECRET, player.id, NOW + 60_000);
    const priv = await fetch(`${on.base}/api/private-set`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(priv.status).toBe(404);
    expect(await priv.json()).toEqual({ error: "not-in-activity" });
  });
});
