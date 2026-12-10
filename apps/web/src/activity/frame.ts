/**
 * #601 PR 2: the start inside Discord's frame, before the app renders: the app's id from the
 * server, then the SDK sign-in (`start.ts`, loaded only here). On a failure the frame shows why.
 */
export { inActivity } from "./detect";

export async function startInFrame(root: HTMLElement): Promise<boolean> {
  const fail = (reason: string) => {
    root.textContent = reason;
    return false;
  };
  try {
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
