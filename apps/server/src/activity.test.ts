import { mkdtempSync, writeFileSync } from "node:fs";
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
