import {
  type Action,
  advanceToDecision,
  applyAction,
  cloneState,
  type GameState,
  getLegalActions,
  getThreat,
  nextMonsterCandidates,
  type PlayerId,
} from "@gojisim/engine";
import { mark } from "../trace";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan last stand";

/** Monster cards raged in one look, at most (a hand is never bigger). */
const MAX_RAGES = 12;

/** The state after `action`, or null when it fails or leaves the bot's main phase. */
function after(state: GameState, action: Action, me: PlayerId) {
  try {
    const next = advanceToDecision(applyAction(state, action));
    return next.result === null && next.turnPlayer === me && !next.pendingChoice
      ? next
      : null;
  } catch {
    return null;
  }
}

/**
 * The state with the bot's deck emptied: the lines are judged on what it knows. An enter ability
 * that reveals the deck's top cards (Godzilla (Fest Godzilla) EBP01-015 gains rage per monster card
 * among them) would otherwise read the hidden order; with no deck it counts nothing.
 */
function blind(state: GameState, me: PlayerId): GameState {
  const copy = cloneState(state);
  const player = copy.players.find((p) => p.id === me);
  if (player) player.deck = [];
  return copy;
}

/** The threat after raging every monster card the bot still can (3.4.5: +5,000 each). */
function threatAfterRaging(state: GameState, me: PlayerId): number {
  let s = state;
  for (let i = 0; i < MAX_RAGES; i++) {
    const rage = getLegalActions(s, me).find((a) => a.type === "gainRage");
    const next = rage ? after(s, rage, me) : null;
    if (!next) break;
    s = next;
  }
  return getThreat(s, me);
}

/**
 * #851 (R-131, Ian's Wrangler mirror, the bot's last turn): with no next monster, a counter against
 * the bot now loses the game (5.15.1.2.1), so this turn's threat is all that counts. The rage-first
 * rules (King protection, v2.3's churn) rage every monster card, saving the King for a later turn;
 * playing one on top instead (8.5.1) can give a bigger threat. In the record, raging all three made
 * 52,000 and the opponent countered with 54,000; stacking Godzilla (2026) ESD03-005 (+15,000 with a
 * rank IV under it) and raging the other two makes 60,000. Lines are judged with the deck hidden.
 * Only a monster card the plan would rage anyway (its rage discard not removed) is weighed as a
 * stack. When the best stack-then-rage line beats raging everything, that stack is freed, and raging and
 * passing wait until it's made: the rage after it is the same. Once it's made this turn, every rage
 * discard is freed and passing waits while one is left, so the line is played through. A turn with
 * no better stack is left to the other rules (a rank 4 monster has no next monster on every turn,
 * and those rules decide what to hold). Other plays are left alone.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 31,
  switch: "wranglerLastStand",
  chose:
    "with no next monster a counter now loses the game, so the stack that makes the biggest threat comes first",
  leftOut:
    "with no next monster a counter now loses the game: stack the monster card that makes the biggest threat before raging",
  apply({ state, actions, me, against, rescued, pruned }) {
    if (state.pendingChoice || state.turnPlayer !== me) return;
    const player = state.players.find((p) => p.id === me);
    if (!player || nextMonsterCandidates(state, player).length > 0) return;
    const rages = actions.filter((a) => a.type === "gainRage");
    // Only a card the plan would spend anyway: its rage discard isn't removed (conserve rage keeps
    // the card when no result is in reach; this rule doesn't overturn that).
    const spent = (a: Action) =>
      "cardInstanceId" in a &&
      rages.some(
        (r) =>
          "cardInstanceId" in r &&
          r.cardInstanceId === a.cardInstanceId &&
          !pruned?.has(r),
      );
    const stacks = actions.filter((a) => a.type === "playMonster" && spent(a));
    // The stack made this turn (8.5.1, once a turn): play the rest of the line, every rage.
    const stacked = state.turnFlags.monsterPlayed;
    if (stacks.length === 0 && !(stacked && rages.length > 0)) return;
    const known = stacks.length > 0 ? blind(state, me) : state;
    let best: Action | undefined;
    let bestThreat = stacks.length > 0 ? threatAfterRaging(known, me) : 0;
    for (const a of stacks) {
      const s = after(known, a, me);
      const threat = s ? threatAfterRaging(s, me) : -1;
      if (threat > bestThreat) {
        best = a;
        bestThreat = threat;
      }
    }
    // The stack first; after it, every rage discard (3.4.5: +5,000 each).
    const take = best ? [best] : stacked ? rages : [];
    if (take.length === 0) return;
    const wait = (a: Action) =>
      a.type === "pass" || (best !== undefined && a.type === "gainRage");
    for (const a of take) {
      against.delete(a);
      pruned?.delete(a);
      mark(rescued, a, ID, "freed");
    }
    for (const a of actions) {
      if (!wait(a)) continue;
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned?.add(a);
    }
  },
});
