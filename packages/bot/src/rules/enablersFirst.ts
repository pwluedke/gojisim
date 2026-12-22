import {
  type Action,
  abilitiesOf,
  type CardInstance,
  type GameState,
  isBattle,
  type PlayerId,
} from "@gojisim/engine";
import { defineRule } from "./defineRule";

/** A plain walk over ability data (objects and arrays). */
type Json = unknown;

/**
 * The battle card count a card's stronger mode asks for: a `chooseOne` option whose condition is
 * "you have N or more battle cards in your zones" (Godzilla vs. Megaguirus EBP01-064: 4, CR v1.2
 * 10.5.3). `null` when the card has no such mode.
 */
export function battleCountMode(
  state: GameState,
  card: CardInstance,
): number | null {
  let need: number | null = null;
  const walk = (value: Json): void => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (!value || typeof value !== "object") return;
    const o = value as Record<string, Json>;
    if (o["effect"] === "chooseOne" && Array.isArray(o["options"]))
      for (const option of o["options"] as Json[]) {
        const c = (option as Record<string, Json> | null)?.["condition"] as
          Record<string, Json> | undefined;
        const count = c?.["count"] as Record<string, Json> | undefined;
        if (
          count?.["owner"] === "you" &&
          count["area"] === "zones" &&
          count["type"] === "Battle" &&
          c?.["op"] === ">=" &&
          typeof c["value"] === "number"
        )
          need = Math.max(need ?? 0, c["value"]);
      }
    for (const v of Object.values(o)) walk(v);
  };
  walk(abilitiesOf(state, card).abilities);
  return need;
}

/** Your battle cards in your zones, as the engine counts them: each stack's top card (4.4.5). */
export function battleCardsInZones(state: GameState, me: PlayerId): number {
  const player = state.players.find((p) => p.id === me);
  if (!player) return 0;
  let n = 0;
  for (const stacks of Object.values(player.zones))
    for (const stack of stacks) {
      const top = stack.at(-1);
      if (top && isBattle(state.cards[top.cardId])) n++;
    }
  return n;
}

/**
 * How many more battle cards your plays from hand can add this turn: different cards in hand that
 * can be played into an empty zone of yours, no more than the empty zones they reach. (A card
 * played on top of another of yours adds none.)
 */
export function battleCardsInReach(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): number {
  const player = state.players.find((p) => p.id === me);
  if (!player) return 0;
  const cards = new Set<string>();
  const zones = new Set<number>();
  for (const a of actions) {
    if (a.type !== "playBattle") continue;
    if (player.zones[a.zone].length > 0) continue;
    cards.add(a.cardInstanceId);
    zones.add(a.zone);
  }
  return Math.min(cards.size, zones.size);
}

/**
 * Card rule 51 (R-104, #767, a tester's record fc303439 moves 66 and 68): play the enablers before
 * the payoff. A strategy card whose stronger mode needs N or more of your battle cards in your
 * zones (Godzilla vs. Megaguirus EBP01-064: 4, then a zone and its neighbours are wiped) waits
 * while you have fewer than N and your battle cards in hand can bring you to N this turn: the
 * battle cards go down first, and the card comes after, on its stronger mode. That holds for a
 * second copy too. Card rule 7 (make the counter or block zone 8) stands down while it does
 * (`outranksRule7`): there, it counted the weak mode as a way to the counter and took it.
 */
export default defineRule({
  id: "card rule 51",
  where: "cardRulesDead",
  order: 30,
  switch: "enablersFirst",
  outranksRule7: true,
  chose:
    "its battle cards go down first, so the strategy card that needs them can use its stronger mode afterwards",
  leftOut:
    "this strategy card's stronger mode needs more of your battle cards in your zones, and the battle cards in your hand can get you there this turn, so they go down first",
  apply({ state, actions, me }) {
    if (state.pendingChoice || state.turnPlayer !== me || state.result)
      return [];
    const player = state.players.find((p) => p.id === me);
    if (!player) return [];
    const have = battleCardsInZones(state, me);
    let reach: number | null = null;
    const held: Action[] = [];
    for (const a of actions) {
      if (a.type !== "activateStrategy") continue;
      const card = player.hand.find((c) => c.instanceId === a.cardInstanceId);
      if (!card) continue;
      const need = battleCountMode(state, card);
      if (need === null || have >= need) continue;
      reach ??= battleCardsInReach(state, actions, me);
      if (have + reach >= need) held.push(a);
    }
    return held;
  },
});
