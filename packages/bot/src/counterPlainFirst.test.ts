import { getLegalActions } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { forcedPlays } from "./cardRules";
import { counters } from "./rules";
import { add, position, real } from "./testkit/wrangler";
import { GAM } from "./wranglerPlan";

/**
 * #782 (R-107, a tester's Bad Bot! on the Level 100 Monster X deck, Dec 22): with the counter one
 * play away and no invasion needed for it (7.4.2), rule 7's forced ways (rule 20: wherever their
 * monster is) are the plays alone; an invasion that gains nothing isn't forced. Before
 * (`counterPlainFirst` off), invasions were looked for alongside the plays and could crowd them
 * out of the shared budget.
 */
describe("#782 counterPlainFirst", () => {
  const build = () => {
    // Your GAM (10,000 with 8 monster cards in your discard pile) counters their rank I monster in zone 7;
    // a monster card in hand pays an invasion.
    const { state, p1, p2 } = position([GAM, "EBP01-002"], 4, 7, 10);
    p1.discard = Array.from({ length: 10 }, () =>
      add(state, real("EBP01-002"), "P1"),
    );
    p2.rage = 0;
    return state;
  };

  it("7.4.2, 8.6: the counter is a play away, so the forced ways are plays; no invasion is forced", () => {
    const state = build();
    expect(counters(state, "P1")).toBe(false);
    const legal = getLegalActions(state, "P1");
    const invades = legal.filter((a) => a.type === "invade");
    expect(invades.length).toBeGreaterThan(0);
    const forced = forcedPlays(state, legal, "P1", {});
    expect(forced.size).toBeGreaterThan(0);
    for (const a of forced) expect(a.type).not.toBe("invade");
    expect([...forced].some((a) => a.type === "playBattle")).toBe(true);
  });

  it("switch off: invasions are ways alongside the plays, as before", () => {
    const state = build();
    const legal = getLegalActions(state, "P1");
    const forced = forcedPlays(state, legal, "P1", {
      counterPlainFirst: false,
    });
    expect([...forced].some((a) => a.type === "invade")).toBe(true);
  });
});
