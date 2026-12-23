import { type Action, getLegalActions } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { counterPlays } from "../cardRules";
import { add, ofCard, position, real, WRANGLER } from "../testkit/wrangler";
import { GAM } from "../wranglerPlan";
import { KING, wranglerV2Verdict } from "../wranglerPlanV2";

/**
 * P1 (the bot, Wrangler) in zone `at` with a rank I monster and two monster cards in hand; P2's
 * monster `top` (a red Godzilla reads as the Wrangler mirror) in zone 5 with `kings` Kings of the
 * Monsters (5,000 counter power each), enough at 4 to counter P1 whatever it does (#457's turn).
 */
function board({
  top = "EBP01-001" as string | undefined,
  at = 4 as 4 | 8,
  kings = 4,
} = {}) {
  const { state, p1, p2 } = position(["EBP01-002", "EBP01-073"], at, 5, 9);
  p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
  p2.invadingMonsterZone = top ? [add(state, real(top), "P2")] : [];
  state.turnFlags = { ...state.turnFlags, invasionUsed: false };
  for (const z of ([1, 2, 3, 5] as const).slice(0, kings))
    p2.zones[z] = [[add(state, real("EBP01-075"), "P2")]];
  const legal = getLegalActions(state, "P1");
  const look = (
    options: Record<string, boolean> = {},
    theirs = undefined as typeof WRANGLER | undefined,
  ) => {
    const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, theirs, options);
    return { ...v, pruned: v.pruned ?? new Set<Action>() };
  };
  const invasions = legal.filter((a) => a.type === "invade");
  return { legal, look, invasions };
}

describe("#787 (R-111): in the Wrangler mirror the Wrangler invades only for a gain this turn (8.6, 7.4.3)", () => {
  it("on a turn that's countered anyway, invasions are removed and #457 doesn't free them; rage discards stay", () => {
    const { legal, look, invasions } = board();
    expect(invasions.length).toBeGreaterThan(0);
    // #789's `wranglerConserveRage` decides the rage discards; this checks the invasions.
    const v = look({ conserveRage: false });
    for (const a of invasions) {
      expect(v.pruned.has(a)).toBe(true);
      expect(v.rescued.has(a)).toBe(false);
    }
    const rages = legal.filter((a) => a.type === "gainRage");
    expect(rages.length).toBeGreaterThan(0);
    expect(rages.some((a) => !v.pruned.has(a))).toBe(true);
  });

  it("the opponent's known decklist marks the mirror too, with no monster of theirs in play", () => {
    const { look, invasions } = board({ top: undefined });
    const v = look({}, WRANGLER);
    for (const a of invasions) expect(v.pruned.has(a)).toBe(true);
  });

  it("against another deck, or with the switch off, nothing changes and #457 frees the invasions", () => {
    // Monster X EBP04-031 isn't a red Godzilla.
    for (const v of [
      board({ top: "EBP04-031" }).look(),
      board().look({ mirrorInvade: false }),
    ]) {
      const invaded = [...v.rescued].filter((a) => a.type === "invade");
      expect(invaded.length).toBeGreaterThan(0);
      for (const a of invaded) expect(v.pruned.has(a)).toBe(false);
    }
  });

  it("an invasion from zone 8 that wins the game (5.13.1.1) stays", () => {
    const { look, invasions } = board({ at: 8, kings: 0 });
    expect(invasions.length).toBeGreaterThan(0);
    const v = look();
    for (const a of invasions) expect(v.pruned.has(a)).toBe(false);
  });

  it("an invasion that's a way to this turn's counter (card rule 7's look) stays; the others go", () => {
    // #388's board (a tester's record e63fd137 move 97): GAM's reset on the invasion and a rage
    // destroy make the counter; P2's monster is a red Godzilla, so it's the mirror.
    const { state, p1, p2 } = position(
      ["EBP01-030", "EBP01-030", "EBP01-004", "EBP03-004", "ESC01-004"],
      4,
      8,
      20,
    );
    p1.invadingMonsterZone = [
      "EBP01-001",
      "ESD01-002",
      "EBP01-008",
      "EBP01-008",
      "EBP01-010",
    ].map((n) => add(state, real(n), "P1"));
    p1.zones[2] = [[add(state, real(KING), "P1")]];
    p1.zones[8] = [[add(state, real(GAM), "P1")]];
    p1.discard = Array.from({ length: 10 }, () =>
      add(state, real("EBP01-002"), "P1"),
    );
    p2.invadingMonsterZone = [
      "EBP01-001",
      "ESD01-002",
      "EBP01-008",
      "EBP01-008",
    ].map((n) => add(state, real(n), "P2"));
    p2.zones[1] = [[add(state, real(KING), "P2")]];
    p2.zones[4] = [
      [add(state, real(GAM), "P2"), add(state, real("EBP01-009"), "P2")],
    ];
    p2.rage = 7;
    const legal = getLegalActions(state, "P1");
    const toCounter = counterPlays(state, legal, "P1", true, true);
    // Not the Godzilla Landing payments: #786's `wranglerKeepLanding` decides those.
    const invasions = legal.filter(
      (a) => a.type === "invade" && ofCard(state, p1, a) !== "EBP01-030",
    );
    expect(invasions.some((a) => toCounter.has(a))).toBe(true);
    expect(invasions.some((a) => !toCounter.has(a))).toBe(true);
    const pruned =
      wranglerV2Verdict(state, legal, "P1", WRANGLER).pruned ??
      new Set<Action>();
    for (const a of invasions) expect(pruned.has(a)).toBe(!toCounter.has(a));
  });
});
