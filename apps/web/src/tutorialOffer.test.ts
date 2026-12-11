import { describe, expect, it } from "vitest";
import { shouldOfferTutorial } from "./tutorialOffer";

/** #624: the menu's one-time tutorial offer, once per account. */
describe("shouldOfferTutorial", () => {
  const me = async () => ({ id: "p1" });
  const signedOut = async () => null;
  const notOffered = () => ({ tutorialOffered: false });
  const remote = (settings: Record<string, unknown> | null) => ({
    settings: async () => ({
      settings,
      updatedAt: settings ? "2026-12-11T00:00:00Z" : null,
    }),
  });

  it("a new account (no settings stored yet): offered", async () => {
    expect(await shouldOfferTutorial(remote(null), me, notOffered)).toBe(true);
  });

  it("an account with settings but no answer yet: offered", async () => {
    expect(
      await shouldOfferTutorial(remote({ sound: true }), me, notOffered),
    ).toBe(true);
  });

  it("answered on another browser (the account says so): not offered again", async () => {
    expect(
      await shouldOfferTutorial(
        remote({ tutorialOffered: true }),
        me,
        notOffered,
      ),
    ).toBe(false);
  });

  it("answered in this browser: not offered, without asking the account", async () => {
    let asked = false;
    const api = {
      settings: async () => (
        (asked = true),
        { settings: null, updatedAt: null }
      ),
    };
    expect(
      await shouldOfferTutorial(api, me, () => ({ tutorialOffered: true })),
    ).toBe(false);
    expect(asked).toBe(false);
  });

  it("signed out (or no accounts): never offered; the menu button is there for everyone", async () => {
    expect(await shouldOfferTutorial(remote(null), signedOut, notOffered)).toBe(
      false,
    );
  });

  it("the account's settings can't be read: not offered (no repeat asks on every failure)", async () => {
    expect(
      await shouldOfferTutorial({ settings: async () => null }, me, notOffered),
    ).toBe(false);
  });
});
