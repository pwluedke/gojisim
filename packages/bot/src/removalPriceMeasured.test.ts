import {
  getLegalActions,
  type PlayerState,
  type ZoneNumber,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import {
  REMOVAL_PRICE,
  REMOVAL_PRICE_MEASURED,
  removalBelowPrice,
  removalVerdicts,
} from "./cardRules";
import { SWITCH_DEFAULTS } from "./switches/settings";
import { add, real, withGodzilla1995 } from "./testkit/cardRules";

/** Heat Ray ESD01-016 in P1's hand with P1's monster in zone 3, one P2 card in `zone`. */
function heatRay(target: string, zone: ZoneNumber) {
  const { state, p1 } = withGodzilla1995();
  const p2 = state.players[1] as PlayerState;
  // Heat Ray destroys their battle cards in its column (their zones 2, 3 and 8 on this board).
  p1.monsterPosition = 3;
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    p1.zones[z] = [];
    p2.zones[z] = [];
  }
  p2.zones[zone] = [[add(state, real(target), "P2")]];
  p1.hand = [add(state, real("ESD01-016"), "P1")];
  return { state, legal: getLegalActions(state, "P1") };
}

describe("card rule 35's measured price (#501 step 2, `removalPriceMeasured`)", () => {
  it("the Heat Ray family is priced at 10,000, measured from game records, against the 5,000 estimate", () => {
    for (const card of Object.keys(REMOVAL_PRICE)) {
      expect(REMOVAL_PRICE[card]).toBe(5000);
      expect(REMOVAL_PRICE_MEASURED[card]).toBe(10000);
    }
    expect(Object.keys(REMOVAL_PRICE_MEASURED).sort()).toEqual(
      Object.keys(REMOVAL_PRICE).sort(),
    );
    // On by default; `removalPrice` (the rule itself) too.
    expect(SWITCH_DEFAULTS.removalPriceMeasured).toBe(1);
    expect(SWITCH_DEFAULTS.removalPrice).toBe(1);
  });

  it("a 5,000 target (Godzilla, King of the Monsters EBP01-075) is spent at the estimate but held at the measured price", () => {
    const { state, legal } = heatRay("EBP01-075", 2);
    const [v] = removalVerdicts(state, legal, "P1", REMOVAL_PRICE_MEASURED);
    expect(v).toMatchObject({ card: "ESD01-016", score: 5000, price: 10000 });
    expect(removalBelowPrice(state, legal, "P1")).toHaveLength(0);
    // Every Heat Ray activation (one per strategy zone) is held.
    const verdicts = removalVerdicts(
      state,
      legal,
      "P1",
      REMOVAL_PRICE_MEASURED,
    );
    expect(verdicts.length).toBeGreaterThan(0);
    expect(
      removalBelowPrice(state, legal, "P1", REMOVAL_PRICE_MEASURED),
    ).toHaveLength(verdicts.length);
  });

  it("a 10,000 target (GAM EBP01-073) is spent at the measured price", () => {
    const { state, legal } = heatRay("EBP01-073", 2);
    const [v] = removalVerdicts(state, legal, "P1", REMOVAL_PRICE_MEASURED);
    expect(v?.score).toBe(10000);
    expect(
      removalBelowPrice(state, legal, "P1", REMOVAL_PRICE_MEASURED),
    ).toHaveLength(0);
  });
});
