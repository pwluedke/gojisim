import type { Action } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { OVERRIDE_GAP, OVERRIDE_VISITS, passOverride } from "./ismcts";

describe('#682 passOverride: the search sets aside a plan line\'s "against" when it values the move clearly higher', () => {
  const pass = { type: "pass", player: "P1" } as Action;
  const invade = {
    type: "invade",
    player: "P1",
    cardInstanceId: "c1",
  } as Action;
  const legal = [pass, invade];
  const keys = ["pass", "invade"];
  // Means in [-1, 1]: value / visits.
  const rootWith = (
    passMean: number,
    invadeMean: number,
    invadeVisits: number,
  ) => ({
    children: new Map([
      ["pass", { visits: 300, value: 300 * passMean }],
      ["invade", { visits: invadeVisits, value: invadeVisits * invadeMean }],
    ]),
  });
  const against = new Map([["invade", new Set(["Wrangler plan Line 1"])]]);
  const on = new Set(["Wrangler plan Line 1"]);

  it("an argued-against invasion 0.18 better with enough visits is played instead of pass", () => {
    expect(
      passOverride(
        pass,
        legal,
        keys,
        new Set(),
        rootWith(-0.2, -0.02, 255),
        against,
        on,
      ),
    ).toBe(invade);
  });

  it("not when its switch is off, the gap is under the bar, or it has too few visits", () => {
    expect(
      passOverride(
        pass,
        legal,
        keys,
        new Set(),
        rootWith(-0.2, -0.02, 255),
        against,
        new Set(),
      ),
    ).toBe(pass);
    expect(
      passOverride(
        pass,
        legal,
        keys,
        new Set(),
        rootWith(-0.2, -0.2 + OVERRIDE_GAP / 2, 255),
        against,
        on,
      ),
    ).toBe(pass);
    expect(
      passOverride(
        pass,
        legal,
        keys,
        new Set(),
        rootWith(-0.2, -0.02, OVERRIDE_VISITS - 1),
        against,
        on,
      ),
    ).toBe(pass);
  });

  it("not for a move another line argued against", () => {
    const other = new Map([["invade", new Set(["Wrangler plan stop churn"])]]);
    expect(
      passOverride(
        pass,
        legal,
        keys,
        new Set(),
        rootWith(-0.2, -0.02, 255),
        other,
        on,
      ),
    ).toBe(pass);
  });
});
