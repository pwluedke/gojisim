/**
 * #601 spike: the Activity check page's script (bundled for the browser by `build.mjs`). Each step
 * is shown on the page and sent to `/activity/report` (no tokens, no names).
 *
 * Paths are from the Activity's root, which Discord maps to `<site>/activity`; `/live` maps to the
 * site itself. An older Activity URL puts everything under `/.proxy`, so that prefix is kept.
 */
import { DiscordSDK } from "@discord/embedded-app-sdk";
import { io } from "socket.io-client";

const base = location.pathname.startsWith("/.proxy") ? "/.proxy" : "";
const list = document.getElementById("steps")!;
const clientId = document.body.dataset.clientId ?? "";
const steps: { step: string; ok: boolean; detail: string }[] = [];

function show(step: string, ok: boolean, detail = "") {
  if (steps.length === 0) list.innerHTML = "";
  steps.push({ step, ok, detail });
  const li = document.createElement("li");
  li.className = ok ? "ok" : "fail";
  li.textContent = `${ok ? "✔" : "✘"} ${step}${detail ? `: ${detail}` : ""}`;
  list.append(li);
}

const reason = (e: unknown) =>
  (e instanceof Error ? e.message : JSON.stringify(e)).slice(0, 120);

/** A socket.io connection over WebSocket only (no polling), then a ping where there's one. */
function socketCheck(
  label: string,
  path: string,
  ping: boolean,
  auth: Record<string, string> = {},
): Promise<void> {
  return new Promise((done) => {
    const socket = io({
      path,
      transports: ["websocket"],
      auth,
      reconnection: false,
      timeout: 10_000,
    });
    const finish = (ok: boolean, detail: string) => {
      show(label, ok, detail);
      socket.close();
      done();
    };
    socket.on("connect", () => {
      if (!ping) return finish(true, "connected");
      socket
        .timeout(5000)
        .emit(
          "ping-check",
          (err: unknown, answer?: { pong?: boolean; transport?: string }) =>
            err || !answer?.pong
              ? finish(false, `connected, no answer (${reason(err)})`)
              : finish(true, `connected, answered over ${answer.transport}`),
        );
    });
    socket.on("connect_error", (e) => finish(false, reason(e)));
  });
}

async function run() {
  show("Page loaded", true, `${location.host}${location.pathname}`);
  const sdk = new DiscordSDK(clientId);
  await sdk.ready();
  show("SDK ready", true, `platform ${sdk.platform}`);
  const { code } = await sdk.commands.authorize({
    client_id: clientId,
    response_type: "code",
    state: "",
    prompt: "none",
    // #601 PR 1: the role check needs the member's roles, as the site's sign-in does.
    scope: ["identify", "guilds.members.read"],
  });
  show("Discord authorize", true, "code received");
  const answer = await fetch(`${base}/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });
  const token = (await answer.json()) as {
    access_token?: string;
    status?: number;
  };
  if (!answer.ok || !token.access_token) {
    show(
      "Token exchange",
      false,
      `server ${answer.status}${token.status ? `, Discord ${token.status}` : ""}`,
    );
    return;
  }
  show("Token exchange", true);
  const auth = await sdk.commands.authenticate({
    access_token: token.access_token,
  });
  show("SDK sign-in", Boolean(auth?.user), "user known");
  await socketCheck("Test socket (/activity/ws)", `${base}/ws`, true);
  // #601 PR 1: a GojiSim session for this Discord user (the Tester role checked).
  const session = await fetch(`${base}/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ access_token: token.access_token }),
  });
  const gojisim = (await session.json()) as { token?: string; error?: string };
  if (!session.ok || !gojisim.token) {
    show(
      "GojiSim session",
      false,
      `server ${session.status}${gojisim.error ? ` (${gojisim.error})` : ""}`,
    );
    return;
  }
  show("GojiSim session", true, "token received");
  await socketCheck(
    "Head to head socket (/socket.io)",
    `${base}/live/socket.io`,
    false,
    { token: gojisim.token },
  );
}

run()
  .catch((e: unknown) => show("Stopped", false, reason(e)))
  .finally(() => {
    void fetch(`${base}/report`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ steps }),
    });
  });
