import { type Card, getCardAbilities, getCardTraits } from "@gojisim/cards";
import {
  type Action,
  type GameState,
  type PlayerId,
  sameColumn,
  type ZoneNumber,
} from "@gojisim/engine";
import {
  hasRevenge,
  invasionWinsNextTurn,
  recursFromDiscard,
} from "./cardRules";
import { payoffCards } from "./keepPayoff";
import { countersAfter, landingZones } from "./landing";
import { boostedZones, columnCard, crushZones } from "./rules";
import type { Decklist } from "./types";

type Json = Record<string, unknown>;
type BattlePlay = Extract<Action, { type: "playBattle" }>;

/** A battle card this rank or higher, or with this much counter power, is one to keep. */
const KEEP_RANK = 6;
const KEEP_POWER = 7000;

/** The objects nested anywhere in an ability. */
function* nested(value: unknown): Generator<Json> {
  if (Array.isArray(value)) for (const v of value) yield* nested(v);
  else if (value && typeof value === "object") {
    yield value as Json;
    for (const v of Object.values(value)) yield* nested(v);
  }
}

/**
 * Whether a card destroys an opponent's battle card of this rank in its monster's column, from its
 * ability data: a monster card in its own column (`this`), a strategy card in the column of the
 * monster it's played beside (`yourMonster`). `arriving` counts [enter] abilities, which a monster
 * already in play has used.
 */
export function clearsColumn(
  card: Card,
  rank: number,
  arriving: boolean,
): boolean {
  const of = card.type === "Strategy" ? "yourMonster" : "this";
  const abilities = getCardAbilities(card.deckCardNumber)
    .abilities as unknown as Json[];
  return abilities.some((ability) => {
    const trigger = ability["trigger"] as Json | undefined;
    if (!arriving && trigger?.["on"] === "enter") return false;
    return [...nested(ability["effects"])].some((e) => {
      if (e["effect"] !== "destroy") return false;
      const select = (e["target"] as Json | undefined)?.["select"] as
        Json | undefined;
      const zones = select?.["zones"] as Json | undefined;
      const limit = select?.["rank"] as Json | undefined;
      return (
        select?.["owner"] === "opponent" &&
        select["type"] === "Battle" &&
        zones?.["relation"] === "sameColumnAs" &&
        zones["of"] === of &&
        (limit?.["op"] !== "<=" || rank <= Number(limit["value"]))
      );
    });
  });
}

/** Plays into a column their next removal can hit: `known` removal, or only `possible`. */
export interface ExposedPlays {
  known: Action[];
  possible: Action[];
}

/**
 * Card rule 50 (R-99 #761, `safeColumn`; a tester, Dec 21), every deck: an important battle card is
 * leaned out of a column (4.4.5.4) the opponent's removal can hit by the end of their next turn,
 * while the same card can go into an empty zone out of reach and off your own monster's path.
 *
 * - Important: rank 6 or higher, 7,000 counter power or more, or a payoff's last copy
 *   (`payoffCards`). A card that comes back from the discard pile or has [revenge] is not.
 * - Known removal: their monster destroys battle cards in its column (Godzilla (2023) EBP01-010),
 *   or your counter this turn brings one in (5.15.1.2; from zones 6 to 8 it lands in the zone
 *   behind, 5.15.1.1). Their monster deck is hidden: with no decklist, a red Godzilla at rank III
 *   counts as one that does.
 * - Possible removal: a strategy card like Heat Ray ESD01-016 in a hidden hand. Every color has
 *   one, so it counts unless their decklist is known and has none.
 * - Left alone: a card that works in their monster's column (Mecha-King Ghidorah EBP02-068), a card
 *   boosted in that zone, and a zone 8 block when their invasion can win next turn (5.13.1.1.2).
 */
export function exposedPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  own: Decklist | undefined,
  theirs: Decklist | undefined,
): ExposedPlays {
  const out: ExposedPlays = { known: [], possible: [] };
  if (state.pendingChoice || state.turnPlayer !== me) return out;
  const player = state.players.find((p) => p.id === me);
  const opponent = state.players.find((p) => p.id !== me);
  const at = opponent?.monsterPosition;
  if (!player || !opponent || !at) return out;
  const top = state.cards[opponent.invadingMonsterZone.at(-1)?.cardId ?? -1];
  if (!top) return out;
  const payoffs = payoffCards(state, me, own);
  const byCard = new Map<string, BattlePlay[]>();
  for (const a of actions) {
    if (a.type !== "playBattle") continue;
    byCard.set(a.cardInstanceId, [...(byCard.get(a.cardInstanceId) ?? []), a]);
  }
  const crush = crushZones(state, player);
  let landings: ZoneNumber[] | undefined;
  for (const [id, plays] of byCard) {
    const held = player.hand.find((c) => c.instanceId === id);
    const card = held ? state.cards[held.cardId] : undefined;
    if (!card || columnCard(card)) continue;
    const rank = card.rank ?? 0;
    const important =
      payoffs.has(id) ||
      rank >= KEEP_RANK ||
      (card.counterOrThreat ?? 0) >= KEEP_POWER;
    if (
      !important ||
      hasRevenge(card.deckCardNumber) ||
      recursFromDiscard(card.deckCardNumber)
    )
      continue;
    const known: ZoneNumber[] = clearsColumn(top, rank, false) ? [at] : [];
    const possible: ZoneNumber[] = [];
    // The counter doesn't depend on the zone of a card that isn't a column card: one play tells.
    const countered = countersAfter(state, plays[0]!, me);
    if (countered) landings ??= landingZones(state, actions, me, at);
    const stands = countered ? (landings ?? [at]) : [at];
    if (countered) {
      const comes = theirs
        ? theirs.monsterDeck.some(
            (c) =>
              c.rank === (top.rank ?? 0) + 1 &&
              getCardTraits(c).some((t) => getCardTraits(top).includes(t)) &&
              clearsColumn(c, rank, true),
          )
        : top.rank === 3 &&
          top.colors.includes("Red") &&
          getCardTraits(top).includes("Godzilla");
      if (comes) known.push(...stands);
    }
    if (
      !theirs ||
      theirs.mainDeck.some(
        (c) => c.type === "Strategy" && clearsColumn(c, rank, true),
      )
    )
      possible.push(...stands);
    const hit = (zones: readonly ZoneNumber[], zone: ZoneNumber) =>
      zones.some((z) =>
        sameColumn({ player: me, zone }, { player: opponent.id, zone: z }),
      );
    const good = plays.some(
      ({ zone }) =>
        player.zones[zone].length === 0 &&
        !crush.has(zone) &&
        !hit(known, zone) &&
        !hit(possible, zone),
    );
    if (!good) continue;
    const boosted = boostedZones(card);
    for (const a of plays) {
      if (boosted.includes(a.zone)) continue;
      if (
        a.zone === 8 &&
        player.zones[8].length === 0 &&
        invasionWinsNextTurn(state, me)
      )
        continue;
      if (hit(known, a.zone)) out.known.push(a);
      else if (hit(possible, a.zone)) out.possible.push(a);
    }
  }
  return out;
}
