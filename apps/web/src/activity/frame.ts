/**
 * #601 PR 2: the start inside Discord's frame, before the app renders: the app's id from the
 * server, then the SDK sign-in (`start.ts`, loaded only here). On a failure the frame shows why.
 */
import { storedActivityToken } from "./detect";

export { inActivity } from "./detect";

export async function startInFrame(root: HTMLElement): Promise<boolean> {
  const fail = (reason: string) => {
    root.textContent = reason;
    return false;
  };
  try {
    // A page load inside the frame: the session this frame kept, no new Discord sign-in.
    const kept = storedActivityToken();
    if (kept && !new URLSearchParams(window.location.search).has("frame_id")) {
      const { applyActivityToken } = await import("./start");
      applyActivityToken(kept);
      return true;
    }
    const config = await fetch("/activity/config");
    if (!config.ok)
      return fail("GojiSim isn't open as a Discord Activity right now.");
    const { clientId } = (await config.json()) as { clientId?: string };
    if (!clientId) return fail("GojiSim's Discord app isn't set up.");
    const { startActivity } = await import("./start");
    const started = await startActivity(clientId);
    return started.ok ? true : fail(started.reason);
  } catch (error) {
    return fail(
      `Signing in through Discord didn't work: ${String(error).slice(0, 120)}`,
    );
  }
}

/**
 * #601 PR 3: where the Activity opens: the signed-in player's challenge game (the newest one
 * they're invited to; only its two players can take its seats), else Play online.
 */
export async function activityGamePath(
  fetchImpl: typeof fetch = (...a) => fetch(...a),
): Promise<string> {
  try {
    const res = await fetchImpl("/api/activity/game");
    if (!res.ok) return "/online";
    const { gameId } = (await res.json()) as { gameId?: string | null };
    return typeof gameId === "string" && /^[0-9a-f-]{36}$/.test(gameId)
      ? `/online/${gameId}`
      : "/online";
  } catch {
    return "/online";
  }
}
