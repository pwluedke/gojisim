import { describe, expect, it, vi } from "vitest";
import { inActivity } from "./detect";
import { withToken } from "./start";

describe("#601 PR 2: GojiSim in Discord's frame", () => {
  it("knows it's in an Activity only from Discord's frame parameters", () => {
    expect(inActivity("?frame_id=f&instance_id=i&platform=desktop")).toBe(true);
    expect(inActivity("?frame_id=f")).toBe(false);
    expect(inActivity("")).toBe(false);
  });

  it("same-origin requests carry the session token; other sites' don't", async () => {
    const inner = vi.fn(async () => new Response("{}"));
    const f = withToken(inner as never, "tok", "https://app.discordsays.com");
    await f("/api/me");
    await f("https://example.com/x");
    await f("/api/decks", { headers: { authorization: "Bearer other" } });
    const auth = (n: number) =>
      new Headers(
        (inner.mock.calls[n] as unknown as [string, RequestInit])[1]?.headers,
      ).get("authorization");
    expect(auth(0)).toBe("Bearer tok");
    expect(auth(1)).toBeNull();
    expect(auth(2)).toBe("Bearer other");
  });
});
