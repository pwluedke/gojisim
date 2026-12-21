import { getCardTraits } from "@gojisim/cards";
import {
  type Action,
  advanceToDecision,
  applyAction,
  behind,
  type GameState,
  getLegalActions,
  sameColumn,
  type ZoneNumber,
} from "@gojisim/engine";
import { counterPlays } from "../cardRules";
import { playOut } from "../mxPlan";
import { counters } from "../rules";
import { mark } from "../trace";
import { GAM } from "../wranglerPlan";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan GAM landing column";

/** Godzilla (2023): with rage, it destroys the battle cards in its column. */
const COLUMN_CLEAR = "EBP01-010";

type BattlePlay = Extract<Action, { type: "playBattle" }>;

/** Whether the bot counters this turn after `play`: the counter is made, or one more play makes it. */
function countersAfter(state: GameState, play: Action, me: string): boolean {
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
 * #424 (R-98, testers' records 5ac1295d move 77 and 1227f3dc move 60): the bot's counter this turn brings in Godzilla
 * (2023) EBP01-010 on a rank III monster (5.15.1.2), which destroys the battle cards in its column
 * on the next turn. The monster lands in its zone, or the zone behind from zone 6 to 8 (5.15.1.1),
 * after the bot's own pushes this turn: in the record it stood in zone 7, Godzilla Landing pushed it
 * to 8, and the counter sent it to zone 3, in line with the Godzilla Against Mechagodzilla in zone 8.
 * So that card goes into an open zone out of every column the monster can land in (and off the
 * bot's own path) when there is one.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 30,
  switch: "wranglerGamLanding",
  chose:
    "this zone is out of the column their rank IV Godzilla (2023) lands in after your counter",
  leftOut:
    "after your counter, their rank IV Godzilla (2023) lands in this column and destroys the card there",
  apply({ state, actions, me, theirs, against, rescued, pruned }) {
    if (!pruned || state.pendingChoice || state.turnPlayer !== me) return;
    const player = state.players.find((p) => p.id === me);
    const opponent = state.players.find((p) => p.id !== me);
    const at = opponent?.monsterPosition;
    if (!player || !opponent || !at) return;
    const number = (a: Action) =>
      "cardInstanceId" in a
        ? state.cards[
            player.hand.find((c) => c.instanceId === a.cardInstanceId)
              ?.cardId ?? -1
          ]?.deckCardNumber
        : undefined;
    const plays = actions.filter(
      (a): a is BattlePlay => a.type === "playBattle" && number(a) === GAM,
    );
    if (plays.length === 0) return;
    const top = state.cards[opponent.invadingMonsterZone.at(-1)?.cardId ?? -1];
    if (top?.rank !== 3) return;
    // Their monster deck is hidden: with no decklist, any red Godzilla may be followed by it.
    const comes = theirs
      ? theirs.monsterDeck.some((c) => c.deckCardNumber === COLUMN_CLEAR)
      : top.colors.includes("Red");
    if (!comes || !getCardTraits(top).includes("Godzilla")) return;
    const most = pushLeft(state, actions, me, at);
    const landings: ZoneNumber[] = [];
    for (let z = at; z <= Math.min(8, at + most); z++)
      landings.push(
        z >= 6
          ? (behind(z as ZoneNumber) ?? (z as ZoneNumber))
          : (z as ZoneNumber),
      );
    const inReach = (zone: ZoneNumber) =>
      landings.some((z) =>
        sameColumn({ player: me, zone }, { player: opponent.id, zone: z }),
      );
    const myAt = player.monsterPosition ?? 0;
    const open = plays.some(
      ({ zone }) =>
        player.zones[zone].length === 0 &&
        !inReach(zone) &&
        !(zone > myAt && zone <= myAt + 2),
    );
    const exposed = plays.filter((a) => inReach(a.zone));
    if (!open || !exposed.some((a) => countersAfter(state, a, me))) return;
    for (const a of exposed) {
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned.add(a);
    }
  },
});
