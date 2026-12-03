import { describe, expect, it } from "vitest";
import { groupOptions, SWITCH_DEFAULTS } from "./switches/settings";

describe("SpaceG plan rule 6 (#391, #497: an invasion's cost, 8.6.1) is on by default", () => {
  it("`spacegMonsterCost` defaults to 1 since its position check (Dec 2), so the plan pays with a monster card when one can", () => {
    expect(SWITCH_DEFAULTS.spacegMonsterCost).toBe(1);
    expect(groupOptions(SWITCH_DEFAULTS, "spaceg").monsterCost).toBe(true);
    // Off (0): the plan's option is off.
    expect(
      groupOptions({ ...SWITCH_DEFAULTS, spacegMonsterCost: 0 }, "spaceg")
        .monsterCost,
    ).toBe(false);
  });
});
