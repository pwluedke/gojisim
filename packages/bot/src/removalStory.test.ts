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
    });
    expect(story).toContain(
      "Heat Ray on Godzilla, King of the Monsters: worth about 5,000, at the 5,000 price.",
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
    });
    expect(story).toContain(
      "It holds Heat Ray: its best target is worth about 2,000, under the 5,000 price.",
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
