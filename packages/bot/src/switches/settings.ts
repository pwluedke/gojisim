import type { SwitchGroup } from "./define";
import { SWITCHES } from "./index";
import { registeredSwitches } from "../registry/switches";

/**
 * #402: the switches' part of `IsmctsSettings` and `ISMCTS_DEFAULTS`, built from the switch
 * files, and each plan's options object built from the settings, so a new switch is a new file,
 * not an edit to a shared list or a new positional parameter.
 */

type Switch = (typeof SWITCHES)[number];
export type SwitchName = Switch["name"];

/** Each switch's setting: a number, or its own type when its default isn't one (`cfTarget`). */
export type SwitchSettings = {
  [S in Switch as S["name"]]: S["default"] extends number
    ? number
    : S["default"];
};

/**
 * A plan's options object, from its group's switch files: each switch under its option key (its
 * name, or its `option`), on unless `false`. A new switch adds a key here by adding its file.
 */
export type GroupOptions<G extends SwitchGroup> = {
  [
    S in Extract<Switch, { group: G }> as S extends {
      option: infer O extends string;
    }
      ? O
      : S["name"]
  ]?: boolean;
};

export const SWITCH_DEFAULTS = Object.fromEntries(
  SWITCHES.map((s) => [s.name, s.default]),
) as SwitchSettings;

/**
 * A plan's options from the settings: each switch of `group` under its option key, on when its
 * setting is above 0 (`{ landing: true, manda: false, ... }`).
 */
export function groupOptions(
  settings: SwitchSettings,
  group: SwitchGroup,
): Record<string, boolean> {
  const own = SWITCHES.filter((s) => s.group === group).map((s) => [
    "option" in s ? s.option : s.name,
    Number(settings[s.name as SwitchName]) > 0,
  ]);
  // Registered (private) switches: their setting when given, else their default.
  const registered = registeredSwitches()
    .filter((s) => s.group === group)
    .map((s) => [
      s.option ?? s.name,
      Number((settings as Record<string, unknown>)[s.name] ?? s.default) > 0,
    ]);
  return Object.fromEntries([...own, ...registered]);
}

/**
 * #493-#496: every registered (private) switch's option, whatever its group, for the `combo` rules
 * that run for every deck: its setting when given, else its default.
 */
export function registeredOptions(
  settings: SwitchSettings,
): Record<string, boolean> {
  return Object.fromEntries(
    registeredSwitches().map((s) => [
      s.option ?? s.name,
      Number((settings as Record<string, unknown>)[s.name] ?? s.default) > 0,
    ]),
  );
}
