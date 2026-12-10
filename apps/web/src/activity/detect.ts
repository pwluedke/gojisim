/**
 * #601: whether the page runs as a Discord Activity: Discord's frame parameters on the URL, or,
 * after a page load inside the frame (Play online moving to a game), the session this frame kept.
 */
export function inActivity(search: string = window.location.search): boolean {
  const q = new URLSearchParams(search);
  if (q.has("frame_id") && q.has("instance_id")) return true;
  return (
    typeof window !== "undefined" &&
    window.self !== window.top &&
    storedActivityToken() !== null
  );
}

const KEY = "gojisim.activity";

type Store = Pick<Storage, "getItem" | "setItem">;

/** `sessionStorage` (this frame only, gone when it closes), or `null` where it's blocked. */
function frameStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** The frame's session token, while it lasts. */
export function storedActivityToken(
  now: number = Date.now(),
  store: Store | null = frameStore(),
): string | null {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return null;
    const { token, expires } = JSON.parse(raw) as {
      token?: unknown;
      expires?: unknown;
    };
    return typeof token === "string" &&
      typeof expires === "number" &&
      expires > now
      ? token
      : null;
  } catch {
    return null;
  }
}

export function storeActivityToken(
  token: string,
  expires: number,
  store: Store | null = frameStore(),
): void {
  try {
    store?.setItem(KEY, JSON.stringify({ token, expires }));
  } catch {
    // Storage blocked: a page load inside the frame then signs in through Discord again.
  }
}
