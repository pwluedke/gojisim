import { describe, expect, it } from "vitest";
import { ruleOn, type Rule } from "../rules/defineRule";
import { ISMCTS_DEFAULTS, ismctsSettings } from "../ismcts";
import { findSwitch, registerSwitch, registeredSwitches } from "./switches";
import { groupOptions, type SwitchSettings } from "../switches/settings";

describe("registered switches (Paul, Dec 6: private rules)", () => {
  // A stand-in for a private rule's switch, registered once for this file.
  const sw = registerSwitch({
    name: "zzTestRegistered",
    default: 1,
    group: "wrangler",
    what: "A test switch.",
    from: "test",
    status: "built",
  });
  const rule = { id: "zz test rule", switch: sw.name } as Rule;
  const settings = (extra: Record<string, number>) =>
    ({ ...ISMCTS_DEFAULTS, ...extra }) as unknown as SwitchSettings;

  it("is found by name and listed; a name a switch file already has is refused", () => {
    expect(findSwitch("zzTestRegistered")).toBe(sw);
    expect(registeredSwitches()).toContain(sw);
    expect(() => registerSwitch({ ...sw, name: "wranglerPlan" })).toThrow();
  });

  it("reads like a switch file in its group's options: its default, or its setting when given", () => {
    const on = groupOptions(settings({}), "wrangler");
    expect(on["zzTestRegistered"]).toBe(true);
    expect(ruleOn(rule, on)).toBe(true);
    const off = groupOptions(settings({ zzTestRegistered: 0 }), "wrangler");
    expect(off["zzTestRegistered"]).toBe(false);
    expect(ruleOn(rule, off)).toBe(false);
    expect(groupOptions(settings({}), "tangler")["zzTestRegistered"]).toBe(
      undefined,
    );
  });

  it("its setting survives the bot's settings (ismctsSettings), so the plan reads it", () => {
    const on = ismctsSettings({ zzTestRegistered: 0 });
    expect(
      groupOptions(on as unknown as SwitchSettings, "wrangler")[
        "zzTestRegistered"
      ],
    ).toBe(false);
  });
});
