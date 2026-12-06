import {
  type Action,
  getLegalActions,
  type PlayerState,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { adviceStory } from "./story";
import { add, real, withGodzilla1995 } from "./testkit/cardRules";
import type { DecisionTrace } from "./trace";

/** Heat Ray ESD01-016 in P1's hand with P1's monster in zone 3, `target` in their zone 2. */
function heatRay(target: string) {
  const { state, p1 } = withGodzilla1995();
  const p2 = state.players[1] as PlayerState;
  // Heat Ray destroys their battle cards in its column (their zones 2, 3 and 8 on this board).
  p1.monsterPosition = 3;
  for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    p1.zones[z] = [];
    p2.zones[z] = [];
  }
  p2.zones[2] = [[add(state, real(target), "P2")]];
  p1.hand = [add(state, real("ESD01-016"), "P1")];
  const legal = getLegalActions(state, "P1");
  const use = legal.find((a) => a.type === "activateStrategy");
  if (!use) throw new Error("Heat Ray can't be used here");
  return { state, legal, use };
}

const pass: Action = { type: "pass", player: "P1" };
const trace = (pick: Action): DecisionTrace => ({
  pick,
  blundered: false,
  alternatives: [{ action: pick, visits: 40, winRate: 0.55 }],
  rules: [],
});

describe("the Advisor's removal price line (#501 step 3, card rule 35)", () => {
  it("a removal card spent: what it hits, worth about how much, against its price", () => {
    // Godzilla, King of the Monsters EBP01-075: 5,000, at the 5,000 price.
    const { state, legal, use } = heatRay("EBP01-075");
    const story = adviceStory({
      start: state,
      me: "P1",
      line: [{ action: use, state }],
      trace: trace(use),
      own: undefined,
      legal,
      settings: { removalPriceMeasured: 0 },
    });
    expect(story).toContain(
      "Heat Ray on Godzilla, King of the Monsters: worth about 5,000, at the 5,000 price.",
    );
  });

  it("threat if left (#501, Nov 20): the line says how much of the worth is the target's threat if left", () => {
    // Destoroyah Aggregate Form EBP01-049, 3,000 now; their guessed deck holds Flying Form
    // EBP01-054 (4,000) and two Godzilla vs. Destoroyah EBP01-062 (+10,000 each): 24,000.
    const { state, legal, use } = heatRay("EBP01-049");
    const p2 = state.players[1] as PlayerState;
    p2.hand = [];
    p2.deck = [
      add(state, real("EBP01-054"), "P2"),
      add(state, real("EBP01-062"), "P2"),
      add(state, real("EBP01-062"), "P2"),
    ];
    const story = (removalThreatIfLeft: number) =>
      adviceStory({
        start: state,
        me: "P1",
        line: [{ action: use, state }],
        trace: trace(use),
        own: undefined,
        legal,
        settings: { removalThreatIfLeft },
      });
    expect(story(1)).toContain(
      "Heat Ray on Destoroyah Aggregate Form: worth about 24,000 (21,000 of it if left), over the 10,000 price.",
    );
    // Off: its counter power now.
    expect(story(0)).toContain(
      "Heat Ray on Destoroyah Aggregate Form: worth about 3,000, under the 10,000 price",
    );
  });

  it("a removal card spent under its price says the search chose it anyway", () => {
    // Kumonga (2004) EBP04-056: 2,000, under the price.
    const { state, legal, use } = heatRay("EBP04-056");
    const story = adviceStory({
      start: state,
      me: "P1",
      line: [{ action: use, state }],
      trace: trace(use),
      own: undefined,
      legal,
      settings: { removalPriceMeasured: 0 },
    });
    expect(story).toContain(
      "Heat Ray on Kumonga (2004): worth about 2,000, under the 5,000 price, but the search found it worth spending now.",
    );
  });

  it("a removal card held: its best target, under the price", () => {
    const { state, legal } = heatRay("EBP04-056");
    const story = adviceStory({
      start: state,
      me: "P1",
      line: [{ action: pass, state }],
      trace: trace(pass),
      own: undefined,
      legal,
      settings: { removalPriceMeasured: 0 },
    });
    expect(story).toContain(
      "It holds Heat Ray: its best target is worth about 2,000, under the 5,000 price.",
    );
  });

  it("#555: by default it states the measured 10,000 price the search uses", () => {
    // GAM EBP01-073: 10,000, at the measured price.
    const gam = heatRay("EBP01-073");
    expect(
      adviceStory({
        start: gam.state,
        me: "P1",
        line: [{ action: gam.use, state: gam.state }],
        trace: trace(gam.use),
        own: undefined,
        legal: gam.legal,
      }),
    ).toContain(
      "Heat Ray on Godzilla Against Mechagodzilla: worth about 10,000, at the 10,000 price.",
    );
    // Godzilla, King of the Monsters: 5,000, under it.
    const king = heatRay("EBP01-075");
    expect(
      adviceStory({
        start: king.state,
        me: "P1",
        line: [{ action: king.use, state: king.state }],
        trace: trace(king.use),
        own: undefined,
        legal: king.legal,
      }),
    ).toContain(
      "worth about 5,000, under the 10,000 price, but the search found it worth spending now.",
    );
  });

  it("with card rule 35 off (`removalPrice` 0), no removal line", () => {
    const { state, legal } = heatRay("EBP04-056");
    const story = adviceStory({
      start: state,
      me: "P1",
      line: [{ action: pass, state }],
      trace: trace(pass),
      own: undefined,
      legal,
      settings: { removalPrice: 0 },
    });
    expect(story).not.toContain("Heat Ray");
  });
});
