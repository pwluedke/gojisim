import { describe, expect, it, onTestFinished, vi } from "vitest";
import { isLeakCheckOn, setLeakCheck } from "../src";
import { requireChoice } from "../src/choices";
import { setup } from "./fixtures/play";

/*
 * Dec 18 (Monarch): the view-leak check. After ESD04-001's public hand pick leaked the hand to the
 * other player, a public choice offering hidden cards throws in tests and stress runs, never in
 * production (off by default; only tests and stress turn it on).
 */
describe("the view-leak check on choices (4.6.2, 4.8.2, 4.9.2)", () => {
  const handChoice = (hidden: boolean, kind: "target" | "nextMonster") => {
    const { state, me } = setup(4);
    const [a, b] = me.hand;
    const options = [a!, b!].map((c) => ({
      id: c.instanceId,
      cardId: c.cardId,
      abilityId: null,
    }));
    return () => requireChoice(state, me.id, kind, "5.2.1", options, hidden);
  };

  it("4.9.2: in tests it's on, and a public choice offering hand cards throws; a private one doesn't", () => {
    expect(isLeakCheckOn()).toBe(true);
    expect(handChoice(false, "target")).toThrow(
      /View leak: a public target choice/,
    );
    expect(handChoice(true, "target")).not.toThrow();
  });

  it("5.15.1.2: a nextMonster choice is exempt (the view hides its options from everyone but its chooser)", () => {
    expect(handChoice(false, "nextMonster")).not.toThrow();
  });

  it("production: the check is off by default, and then the same public choice doesn't throw", async () => {
    vi.resetModules();
    const fresh = await import("../src/choices");
    expect(fresh.isLeakCheckOn()).toBe(false);
    setLeakCheck(false);
    onTestFinished(() => setLeakCheck(true));
    expect(handChoice(false, "target")).not.toThrow();
  });
});
