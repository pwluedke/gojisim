import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs script of the bot-check workflow, no types.
import { bSettings } from "../../../.github/bot-check/bsettings.mjs";

// Dec 25 (#835's check): the workflow's `b_settings` input, the opponent seat's switches.
describe("bot check b_settings", () => {
  it("empty leaves seat b as before", () => {
    expect(bSettings("")).toBe("");
    expect(bSettings("  ")).toBe("");
  });

  it("takes comma-separated name=number pairs", () => {
    expect(bSettings("noLandingPay=0")).toBe("noLandingPay=0");
    expect(bSettings("noLandingPay=0, difficulty=100")).toBe(
      "noLandingPay=0,difficulty=100",
    );
  });

  it("refuses anything else, so no deck list or other text comes in through it", () => {
    for (const bad of [
      "aDeck=foo",
      "noLandingPay=0;x=1",
      "1 Godzilla",
      "x=1\ny=2",
      "x=" + "1".repeat(400),
    ])
      expect(() => bSettings(bad)).toThrow(/name=number/);
  });
});
