import type { SwitchDef } from "../switches/define";
import { SWITCHES } from "../switches";

/**
 * Private switches (Paul, Dec 6, the combo lines): a rule kept out of this repo registers its
 * switch here when its file loads, from the gitignored `private/` checkout (the Node bot tools load
 * it: `tools/bots/src/privateRules.ts`). This repo registers none, so without the checkout the
 * list is empty and nothing changes. A registered switch reads like a switch file: its setting
 * (`<name>=0`) when one is given, else its default.
 */
const REGISTERED: SwitchDef[] = [];

/** Adds a switch; a name that's already a switch is refused. */
export function registerSwitch<const T extends SwitchDef>(def: T): T {
  if (findSwitch(def.name))
    throw new Error(`There's already a switch named ${def.name}.`);
  REGISTERED.push(def);
  return def;
}

/** The registered switches (none without the private checkout). */
export const registeredSwitches = (): readonly SwitchDef[] => REGISTERED;

/** A switch by name: a switch file's, else a registered one. */
export function findSwitch(name: string): SwitchDef | undefined {
  return (
    (SWITCHES as readonly SwitchDef[]).find((s) => s.name === name) ??
    REGISTERED.find((s) => s.name === name)
  );
}
