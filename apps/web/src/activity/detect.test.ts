import { describe, expect, it, vi } from "vitest";
import { storeActivityToken, storedActivityToken } from "./detect";
import { activityGamePath } from "./frame";

describe("#601 PR 3: the Activity across page loads", () => {
  it("keeps the frame's session until it expires", () => {
    const map = new Map<string, string>();
    const store = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
    expect(storedActivityToken(1000, store)).toBeNull();
    storeActivityToken("tok", 2000, store);
    expect(storedActivityToken(1000, store)).toBe("tok");
    expect(storedActivityToken(2000, store)).toBeNull();
  });

  it("opens the player's challenge game, else Play online", async () => {
    const answer = (body: object, status = 200) =>
      vi.fn(async () => Response.json(body, { status }));
    expect(
      await activityGamePath(
        answer({ gameId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" }) as never,
      ),
    ).toBe("/online/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    expect(await activityGamePath(answer({ gameId: null }) as never)).toBe(
      "/online",
    );
    expect(await activityGamePath(answer({ error: "x" }, 401) as never)).toBe(
      "/online",
    );
    expect(
      await activityGamePath(answer({ gameId: "../admin" }) as never),
    ).toBe("/online");
  });
});
