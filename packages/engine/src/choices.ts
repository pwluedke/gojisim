import { appendLog } from "./state";
import type { ChoiceKind, ChoiceOption, GameState, PlayerId } from "./types";

/**
 * The view-leak check (Dec 18, after ESD04-001's public hand pick): with it on, raising a public
 * choice that offers a card from a hand, deck or monster deck (not revealed, 5.10) throws, so a
 * leak shows up in the test that reaches it. Tests and stress turn it on with `setLeakCheck`;
 * it's off by default and production never turns it on.
 */
let leakCheck = false;

export function setLeakCheck(on: boolean): void {
  leakCheck = on;
}

export function isLeakCheckOn(): boolean {
  return leakCheck;
}

/** Throws when a public choice would show the other player hidden cards (the view-leak check). */
function checkLeak(
  state: GameState,
  kind: ChoiceKind,
  rule: string,
  options: ChoiceOption[],
): void {
  // 5.15.1.2: the next monster comes from the monster deck, and the view hides a nextMonster
  // choice's options from everyone but its chooser (view.ts), so it isn't a leak.
  if (kind === "nextMonster") return;
  const hidden = new Set<string>();
  for (const p of state.players)
    for (const area of [p.hand, p.deck, p.monsterDeck])
      for (const c of area) hidden.add(c.instanceId);
  const leaked = options.filter(
    (o) => hidden.has(o.id) && !state.revealed.includes(o.id),
  );
  if (leaked.length > 0)
    throw new Error(
      `View leak: a public ${kind} choice (${rule}) offers ${leaked.length} hidden ${leaked.length === 1 ? "card" : "cards"}`,
    );
}

/**
 * Stops the engine until `player` makes a choice: sets `state.pendingChoice`. The log records
 * only the kind and the number of options, since options may be hidden cards. `hidden` marks
 * options only the chooser may see (their hand, a searched deck).
 */
export function requireChoice(
  state: GameState,
  player: PlayerId,
  kind: ChoiceKind,
  rule: string,
  options: ChoiceOption[],
  hidden = false,
): void {
  if (leakCheck && !hidden) checkLeak(state, kind, rule, options);
  const id = state.nextChoiceId++;
  state.pendingChoice = hidden
    ? { id, player, kind, rule, options, private: true }
    : { id, player, kind, rule, options };
  appendLog(state, "choiceRequired", player, {
    rule,
    kind,
    choiceId: id,
    optionCount: options.length,
  });
}

/**
 * Whether `player` is asked a choice with a single legal option, which the engine would otherwise
 * make alone: every kind with `confirmSingleOption` (M5e), target picks only with the older
 * `confirmSingleTarget` (M5d), so records made with it replay unchanged.
 */
export function confirmsSingleOption(
  state: GameState,
  player: PlayerId,
  kind: "target" | "other",
): boolean {
  if (state.confirmSingleOption?.includes(player)) return true;
  return (
    kind === "target" && state.confirmSingleTarget?.includes(player) === true
  );
}
