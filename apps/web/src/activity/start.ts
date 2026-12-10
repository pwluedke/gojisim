/**
 * #601 PR 2: GojiSim inside a Discord Activity. Discord loads the site's root in its frame with
 * `frame_id` (and `instance_id`) on the URL. Then, before the app renders:
 *
 * 1. the Embedded App SDK signs the player in (Discord authorize, the code traded at
 *    `/activity/token`, SDK authenticate);
 * 2. `/activity/session` checks the Tester role and gives a GojiSim session token, kept in
 *    memory (`activitySession.ts`);
 * 3. same-origin requests carry it as `Authorization: Bearer` (a page in the frame can't count on
 *    the site's cookie), and head to head's handshake sends it too;
 * 4. the app opens on Play online.
 *
 * The SDK loads only here, so the site outside Discord never downloads it.
 */
import { setActivityToken } from "../online/activitySession";
import { storeActivityToken } from "./detect";

/** Same-origin requests get the token; other sites' requests are left alone. */
export function withToken(
  fetchImpl: typeof fetch,
  token: string,
  origin: string,
): typeof fetch {
  return (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      origin,
    );
    if (url.origin !== origin) return fetchImpl(input, init);
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    if (!headers.has("authorization"))
      headers.set("authorization", `Bearer ${token}`);
    return fetchImpl(input, { ...init, headers });
  };
}

/** The session for this page: head to head's handshake and every same-origin request. */
export function applyActivityToken(token: string): void {
  setActivityToken(token);
  window.fetch = withToken(
    window.fetch.bind(window),
    token,
    window.location.origin,
  );
}

export type ActivityStart =
  | { ok: true; name: string; instanceId: string; channelId: string | null }
  | { ok: false; reason: string };

const post = async (path: string, body: object) => {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return {
    res,
    json: (await res.json().catch(() => ({}))) as Record<string, unknown>,
  };
};

export async function startActivity(clientId: string): Promise<ActivityStart> {
  const { DiscordSDK } = await import("@discord/embedded-app-sdk");
  const sdk = new DiscordSDK(clientId);
  await sdk.ready();
  const { code } = await sdk.commands.authorize({
    client_id: clientId,
    response_type: "code",
    state: "",
    prompt: "none",
    scope: ["identify", "guilds.members.read"],
  });
  const exchange = await post("/activity/token", { code });
  const accessToken = exchange.json["access_token"];
  if (!exchange.res.ok || typeof accessToken !== "string")
    return { ok: false, reason: "Discord didn't accept the sign-in." };
  await sdk.commands.authenticate({ access_token: accessToken });
  const session = await post("/activity/session", {
    access_token: accessToken,
  });
  const token = session.json["token"];
  if (session.res.status === 403)
    return {
      ok: false,
      reason:
        "GojiSim is open to testers: you need the Tester role in the GojiSim server.",
    };
  if (!session.res.ok || typeof token !== "string")
    return { ok: false, reason: "GojiSim couldn't start your session." };
  applyActivityToken(token);
  const expires = session.json["expires"];
  if (typeof expires === "number") storeActivityToken(token, expires);
  return {
    ok: true,
    name: String(session.json["name"] ?? ""),
    instanceId: sdk.instanceId,
    channelId: sdk.channelId,
  };
}
