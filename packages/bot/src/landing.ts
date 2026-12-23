import {
  type Action,
  advanceToDecision,
  applyAction,
  behind,
  type GameState,
  type ZoneNumber,
} from "@gojisim/engine";
import { getLegalActions } from "./legal";
import { counterPlays } from "./cardRules";
import { playOut } from "./mxPlan";
import { counters } from "./rules";

/** Whether the bot counters this turn after `play`: the counter is made, or one more play makes it. */
export function countersAfter(
  state: GameState,
  play: Action,
  me: string,
): boolean {
  try {
    const s = advanceToDecision(applyAction(state, play));
    return (
      counters(s, me) ||
      (s.turnPlayer === me &&
        !s.pendingChoice &&
        counterPlays(s, getLegalActions(s, me), me, true).size > 0)
    );
  } catch {
    return false;
  }
}

/**
 * How many zones the bot can still push their monster this turn (5.13.1): each strategy card once,
 * one a strategy zone (Godzilla Landing), and one monster play (Godzilla (2004)).
 */
function pushLeft(
  state: GameState,
  actions: readonly Action[],
  me: string,
  at: number,
): number {
  const pushOf = (a: Action) => {
    const to = playOut(state, a)?.players.find(
      (p) => p.id !== me,
    )?.monsterPosition;
    return Math.max(0, (to ?? at) - at);
  };
  let monster = 0;
  const strategies = new Map<string, number>();
  const zones = new Set<number>();
  for (const a of actions)
    if (a.type === "playMonster") monster = Math.max(monster, pushOf(a));
    else if (a.type === "activateStrategy") {
      zones.add(a.strategyZone);
      if (!strategies.has(a.cardInstanceId))
        strategies.set(a.cardInstanceId, pushOf(a));
    }
  return [...strategies.values()]
    .sort((x, y) => y - x)
    .slice(0, zones.size)
    .reduce((sum, n) => sum + n, monster);
}

/**
 * The zones their monster can stand in after the bot's counter this turn: its zone, or the zone
 * behind from zone 6 to 8 (5.15.1.1), after each number of pushes the bot has left. Shared by the
 * Wrangler's GAM rule (#424) and card rule 50 (#761).
 */
export function landingZones(
  state: GameState,
  actions: readonly Action[],
  me: string,
  at: ZoneNumber,
): ZoneNumber[] {
  const most = pushLeft(state, actions, me, at);
  const landings: ZoneNumber[] = [];
  for (let z = at; z <= Math.min(8, at + most); z++)
    landings.push(
      z >= 6
        ? (behind(z as ZoneNumber) ?? (z as ZoneNumber))
        : (z as ZoneNumber),
    );
  return landings;
}
