/**
 * #601: inside a Discord Activity the site's cookie can't be relied on, so the app keeps the
 * GojiSim session token from `/activity/session` here (in memory only, never in storage) and
 * sends it on head to head's handshake and the API calls. Outside an Activity it stays empty.
 */
let token: string | null = null;

export function activityToken(): string | null {
  return token;
}

export function setActivityToken(value: string | null): void {
  token = value;
}

/** The handshake's `auth` for head to head: the token when there is one. */
export function socketAuth(): { token?: string } {
  return token ? { token } : {};
}
