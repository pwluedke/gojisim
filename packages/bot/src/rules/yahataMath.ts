import { type Action, type GameState, type PlayerId } from "@gojisim/engine";
import { getLegalActions } from "../legal";
import { winsNow } from "../cardRules";
import { playOut } from "../counterReach";
import { counters } from "../rules";
import { defineRule } from "./defineRule";

/** Operation Yahata: "Advance your opponent's monster card to zone 8." Rank 8 (8.3.1). */
export const YAHATA = "EBP05-067";

/** The most plays and choices the counter search looks at (as `counterWithin`). */
const NODES = 160;
/** Battle card plays after Yahata and one strategy card (four King Ghidorah (2024) at most). */
const BATTLE_PLAYS = 4;

const deckSize = (state: GameState, me: PlayerId) =>
  state.players.find((p) => p.id === me)?.deck.length ?? 0;

const handNumber = (state: GameState, a: Action, me: PlayerId) => {
  if (!("cardInstanceId" in a)) return undefined;
  const card = state.players
    .find((p) => p.id === me)
    ?.hand.find((c) => c.instanceId === a.cardInstanceId);
  return card ? state.cards[card.cardId]?.deckCardNumber : undefined;
};

/**
 * (a) Win now (CR v1.2 5.13.1.2, 11.3): after Yahata, an invasion wins this turn. Yahata advances
 * their monster to zone 8, and every battle card of theirs in a zone it enters is crushed (11.3),
 * so an empty zone 8 lets the invasion through. The play-out checks everything else: the invasion
 * still unused, and nothing that stops it (a lock in your column, Entangling Fear).
 */
export function yahataWins(after: GameState, me: PlayerId): boolean {
  if (after.result) return after.result.winner === me;
  if (after.turnPlayer !== me || after.pendingChoice) return false;
  return getLegalActions(after, me).some(
    (a) => a.type === "invade" && winsNow(after, a, me),
  );
}

/**
 * (b) Certain counter (7.4.3, 5.15.1.1: countered from zone 8, their monster goes back to zone 3):
 * after Yahata, the counter is made with at most one strategy card (Yahata takes one of the two
 * strategy zones; Gravity Beam halves their rage and turns King Ghidorah (2024) to 28,000) and up
 * to four battle card plays (King Ghidorah (2024) is rank 8, legal once their monster is in zone 8,
 * 8.2.1). Only cards in hand and on the board count: a line that draws a card is no certainty, so
 * it doesn't count. Each card and zone is tried once.
 */
export function yahataCounters(after: GameState, me: PlayerId): boolean {
  if (after.result || after.turnPlayer !== me) return false;
  const deck = deckSize(after, me);
  let nodes = NODES;
  const sure = (t: GameState) => deckSize(t, me) === deck && !t.result;
  const battles = (t: GameState, left: number): boolean => {
    if (nodes-- <= 0) return false;
    if (counters(t, me)) return true;
    if (left === 0 || t.turnPlayer !== me || t.pendingChoice) return false;
    const seen = new Set<string>();
    for (const a of getLegalActions(t, me)) {
      if (a.type !== "playBattle") continue;
      const key = `${handNumber(t, a, me) ?? ""}@${a.zone}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const u = playOut(t, a, me);
      if (u && sure(u) && battles(u, left - 1)) return true;
    }
    return false;
  };
  if (after.pendingChoice) return false;
  if (battles(after, BATTLE_PLAYS)) return true;
  const tried = new Set<string>();
  for (const a of getLegalActions(after, me)) {
    if (a.type !== "activateStrategy") continue;
    const number = handNumber(after, a, me) ?? "";
    if (tried.has(number)) continue;
    tried.add(number);
    const u = playOut(after, a, me);
    if (u && sure(u) && battles(u, BATTLE_PLAYS)) return true;
  }
  return false;
}

/**
 * Card rule 52 (Paul, Dec 22: "play Yahata and bring them to 8 only if you've done the math and
 * you can certainly counter them back to zone 3"): Operation Yahata EBP05-067 is played only when
 * (a) an invasion after it wins this turn, or (b) after it the counter is certain (see
 * `yahataCounters`). Otherwise it's held, or discarded to invade (it's a Minus Zero invade-2
 * card). Yahata is rank 8, so it's legal only with your monster in zone 8 (8.3.1): on the
 * King Ghidorah (2024) line you start in 6 or 7, invade into 8 first (the turn's invasion), then
 * Yahata. Any deck that runs it.
 */
export default defineRule({
  id: "card rule 52",
  where: "cardRulesDead",
  order: 31,
  switch: "yahataMath",
  chose:
    "it keeps Operation Yahata for a win now or a certain counter, since Yahata brings their monster to zone 8",
  leftOut:
    "playing Operation Yahata now would bring their monster to zone 8 without a win now or a certain counter to send it back to zone 3",
  apply({ state, actions, me }) {
    if (state.pendingChoice || state.turnPlayer !== me || state.result)
      return [];
    const held: Action[] = [];
    let verdict: boolean | null = null;
    for (const a of actions) {
      if (a.type !== "activateStrategy") continue;
      if (handNumber(state, a, me) !== YAHATA) continue;
      if (verdict === null) {
        const after = playOut(state, a, me);
        verdict =
          !!after && (yahataWins(after, me) || yahataCounters(after, me));
      }
      if (!verdict) held.push(a);
    }
    return held;
  },
});
