import { getLegalActions, type ZoneNumber } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { add, ofCard, position, real, WRANGLER } from "../testkit/wrangler";
import { wranglerV2Verdict } from "../wranglerPlanV2";

const GAM = "EBP01-073";
const LANDING = "EBP01-030";

/**
 * P1 (the bot, Wrangler) in zone 3 with its counter made (Kings in zones 1 and 2 at 3 rage), 8
 * monster cards in its discard pile and a GAM in hand; P2's `top` in `oppAt`.
 */
function gamZones({
  hand = [GAM, LANDING],
  top = "EBP01-008",
  oppAt = 7 as ZoneNumber,
  kings = [1, 2] as ZoneNumber[],
  on = true,
  mine = "EBP01-010",
  theirs = undefined as typeof WRANGLER | undefined,
} = {}) {
  const { state, p1, p2 } = position(hand, 3, oppAt, 15);
  p1.invadingMonsterZone = [add(state, real(mine), "P1")];
  p1.rage = 3;
  p1.discard = Array.from({ length: 8 }, () =>
    add(state, real("EBP01-002"), "P1"),
  );
  for (const z of kings) p1.zones[z] = [[add(state, real("EBP01-075"), "P1")]];
  p2.invadingMonsterZone = [add(state, real(top), "P2")];
  p2.rage = 0;
  const legal = getLegalActions(state, "P1");
  // The safe-zone rule (#532) is off, so what's left is this rule's work alone.
  const pruned = wranglerV2Verdict(state, legal, "P1", WRANGLER, theirs, {
    gamLanding: on,
    safeZone: false,
  }).pruned;
  return legal
    .flatMap((a) =>
      a.type === "playBattle" && ofCard(state, p1, a) === GAM && !pruned?.has(a)
        ? [a.zone]
        : [],
    )
    .sort();
}

describe("#424 (R-98): GAM stays out of the column Godzilla (2023) lands in after the bot's counter (5.15.1.1, 4.4.5.4)", () => {
  it("their rank III in zone 7 with a Landing to play: zone 8 (a push to 8, then behind to 3) and zone 2 (behind 7 is 4) are out", () => {
    expect(gamZones({ on: false })).toEqual(
      expect.arrayContaining([2, 6, 7, 8]),
    );
    const left = gamZones();
    expect(left).toEqual(expect.arrayContaining([6, 7]));
    for (const z of [2, 8]) expect(left).not.toContain(z);
  });

  it("without a push left, only the column of zone 4 (behind 7) is out", () => {
    const left = gamZones({ hand: [GAM] });
    expect(left).toContain(8);
    expect(left).not.toContain(2);
  });

  it("a monster that pushes on entering (Godzilla (2004) EBP01-008) counts as a push too", () => {
    const over = { hand: [GAM, "EBP01-008"], mine: "ESD01-002" };
    expect(gamZones({ ...over, on: false })).toContain(8);
    expect(gamZones(over)).not.toContain(8);
  });

  it("stays out when no rank IV Godzilla (2023) can follow (5.15.1.2) or no counter comes (7.4.3)", () => {
    // Rank II, a rank III of another trait and color, and a known deck without it.
    const without = {
      ...WRANGLER,
      monsterDeck: WRANGLER.monsterDeck.slice(0, 3),
    };
    for (const over of [
      { top: "ESD01-002" },
      { top: "EBP04-033" },
      { theirs: without },
      { kings: [] as ZoneNumber[], hand: [GAM] },
    ])
      expect(gamZones(over)).toEqual(gamZones({ ...over, on: false }));
  });
});
