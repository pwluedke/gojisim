import { getCardAbilities } from "@gojisim/cards";
import { handPlayRankOver } from "./actions";
import {
  type CardChange,
  cardChanges,
  counterPowerOf,
  getCounterPower,
  getRank,
  getThreat,
} from "./stats";
import { type GameState, type PlayerId, ZONE_NUMBERS } from "./types";
import { getPlayerView, type PlayerView } from "./view";

/*
 * The board model (moved from apps/web in M9a): what one seat's board shows, built from that
 * seat's `getPlayerView` plus public numbers. `/play` builds it in the browser; the head to head
 * server (M9a) builds it per seat and sends only that, so hidden cards never leave the server.
 */

/** A seat on the board (the two players are always P1 and P2). */
export type SeatId = "P1" | "P2";

/** The view with the other player's hand cards face up (and in the view's card catalog). */
function withOpenHand(
  view: PlayerView,
  state: GameState,
  bottom: SeatId,
): PlayerView {
  const other = state.players.find((p) => p.id !== bottom);
  if (!other) return view;
  const cards = { ...view.cards };
  for (const card of other.hand) {
    const data = state.cards[card.cardId];
    if (data) cards[card.cardId] = data;
  }
  return {
    ...view,
    cards,
    players: view.players.map((p) =>
      p.id === other.id
        ? {
            ...p,
            hand: { ...p.hand, cards: other.hand.map((c) => ({ ...c })) },
          }
        : p,
    ) as PlayerView["players"],
  };
}

/**
 * The view with the card data of the pending choice's options, and of the cards it is placing,
 * in its catalog. A searched deck (5.8, 12.6.2) is hidden, so `getPlayerView` names its cards
 * only as options; without this an online player saw them with no picture (Paul, Dec 20). Only
 * the player choosing gets it: the other seat's view has no options for a private choice.
 */
function withChoiceCards(
  view: PlayerView,
  state: GameState,
  bottom: SeatId,
): PlayerView {
  const choice = view.pendingChoice;
  if (!choice?.options || choice.player !== bottom) return view;
  const cards = { ...view.cards };
  const ids = [
    ...choice.options.map((o) => o.cardId),
    ...(choice.picked ?? []).map((p) => p.cardId),
    choice.placing ?? null,
  ];
  for (const id of ids) {
    const data = id === null ? undefined : state.cards[id];
    if (data) cards[data.id] = data;
  }
  return { ...view, cards };
}

/**
 * Everything the board shows, built for the bottom player: their `getPlayerView` (so hidden
 * information never reaches the board) plus public numbers read through the 10.8.1 layers.
 */
export interface BoardModel {
  bottom: SeatId;
  top: SeatId;
  view: PlayerView;
  /** Counter power of each battle card on top of a zone stack, by instance id (public). */
  counterPower: Record<string, number>;
  /** Threat of each invading monster (`getThreat`). */
  threat: Record<string, number>;
  /** Each player's total counter power for their next counter phase (7.4.2). */
  totalCounterPower: Record<string, number>;
  /** Each player's invading monster's rank with effects (`getRank`), null without a monster. */
  monsterRank: Record<string, number | null>;
  /**
   * Every change in force on each card on the field (M5d, `cardChanges`), by instance id: zone
   * tops, the invading monster and strategy cards. Cards with none are left out.
   */
  changes: Record<string, CardChange[]>;
  /** "Show opponent's hand" is on (M5h #13): the top player's hand is face up and fans out. */
  openHand: boolean;
  /**
   * #138 Mecha-Check: for each Mecha-King Ghidorah (EBP02-068) in the bottom player's hand, by
   * instance id, how many more non-rank 23 King Ghidorah cards its discard pile needs before
   * the card can be played at the opponent's monster's zone now (`mechaCheckNeeded`).
   */
  mechaCheck: Record<string, number>;
  /**
   * #182: for each card in the bottom player's hand with a "can't be played while your discard
   * pile has N or fewer <type> cards" rule (Godzilla Against Mechagodzilla, EBP01-073), by
   * instance id, how many more such cards the discard pile needs (`discardNeeded`).
   */
  discardCheck: Record<string, DiscardNeed>;
}

/** #182: the cards a hand card's play rule still needs in your discard pile, and their type. */
export interface DiscardNeed {
  needed: number;
  /** The card type counted (`Monster`), or `null` for any card. */
  type: string | null;
}

/** Mecha-King Ghidorah: 2 ranks lower for each non-rank 23 King Ghidorah card in your discard pile. */
export const MECHA_KING_GHIDORAH = "EBP02-068";
/**
 * Every Mecha-King Ghidorah with that play rule (8.2.1), by base card number so each of their
 * prints (parallels) counts too: EBP02-068 and its EBP05 reprint EBP05-049 (Paul, Dec 23, #815).
 */
export const MECHA_KING_GHIDORAHS: ReadonlySet<string> = new Set([
  MECHA_KING_GHIDORAH,
  "EBP05-049",
]);
const RANKS_PER_KING_GHIDORAH = 2;

/**
 * #138: the King Ghidorah cards a Mecha-King Ghidorah (either print, `MECHA_KING_GHIDORAHS`) in `player`'s hand still needs, from the
 * engine's own play rank check (`handPlayRankOver`, every reduction counted): 0 exactly when its
 * rank allows the play. `null` for any other card, or when it can't be played at all.
 */
export function mechaCheckNeeded(
  state: GameState,
  player: PlayerId,
  instanceId: string,
): number | null {
  const card = state.players
    .find((p) => p.id === player)
    ?.hand.find((c) => c.instanceId === instanceId);
  const data = state.cards[card?.cardId ?? -1];
  if (!data || !MECHA_KING_GHIDORAHS.has(data.baseCardNumber)) return null;
  const over = handPlayRankOver(state, player, instanceId);
  if (over === null) return null;
  return Math.max(0, Math.ceil(over / RANKS_PER_KING_GHIDORAH));
}

/** The Mecha-Check tooltip's text (Paul's wording). */
export function mechaCheckText(needed: number): string {
  if (needed === 0) return "Mecha-Check: ready to play.";
  return `Mecha-Check: ${needed} more King Ghidorah card${needed === 1 ? "" : "s"} needed in your discard pile to play this.`;
}

/**
 * #182: a hand card's discard pile requirement, read from its play rule (not its name): a
 * `playRule` forbidding the play while the count of your discard pile's cards (of a type, if
 * given) is at most N. The card needs N + 1; `null` for a card with no such rule.
 */
export function discardNeeded(
  state: GameState,
  player: PlayerId,
  instanceId: string,
): DiscardNeed | null {
  const me = state.players.find((p) => p.id === player);
  const card = me?.hand.find((c) => c.instanceId === instanceId);
  const data = state.cards[card?.cardId ?? -1];
  if (!me || !data) return null;
  for (const ability of getCardAbilities(data.deckCardNumber)
    .abilities as unknown as Record<string, unknown>[]) {
    const forbidden = ability["forbidden"] as
      Record<string, unknown> | undefined;
    const count = forbidden?.["count"] as Record<string, unknown> | undefined;
    if (
      ability["kind"] !== "playRule" ||
      !count ||
      count["owner"] !== "you" ||
      count["area"] !== "discard" ||
      forbidden?.["op"] !== "<=" ||
      typeof forbidden["value"] !== "number"
    )
      continue;
    const type = typeof count["type"] === "string" ? count["type"] : null;
    const have = me.discard.filter(
      (c) => type === null || state.cards[c.cardId]?.type === type,
    ).length;
    return { needed: Math.max(0, forbidden["value"] + 1 - have), type };
  }
  return null;
}

/** #182's tooltip text (Paul confirms the wording in review). */
export function discardNeededText({ needed, type }: DiscardNeed): string {
  if (needed === 0) return "Ready to play.";
  const kind = type ? `${type.toLowerCase()} card` : "card";
  return `${needed} more ${kind}${needed === 1 ? "" : "s"} needed in your discard pile to play this.`;
}

/**
 * `openHand` (M5h #13, "Show opponent's hand"): the top player's hand shows face up. Only the
 * board sees it; the bot still plays from its own view.
 */
export function boardModel(
  state: GameState,
  bottom: SeatId,
  openHand = false,
): BoardModel {
  const base = withChoiceCards(getPlayerView(state, bottom), state, bottom);
  const view = openHand ? withOpenHand(base, state, bottom) : base;
  const counterPower: Record<string, number> = {};
  const threat: Record<string, number> = {};
  const totalCounterPower: Record<string, number> = {};
  const monsterRank: Record<string, number | null> = {};
  const changes: Record<string, CardChange[]> = {};
  const noteChanges = (instanceId: string) => {
    const found = cardChanges(state, instanceId);
    if (found.length > 0) changes[instanceId] = found;
  };
  for (const player of state.players) {
    for (const zone of ZONE_NUMBERS)
      for (const stack of player.zones[zone]) {
        const top = stack[stack.length - 1];
        if (top) {
          counterPower[top.instanceId] = getCounterPower(state, top);
          noteChanges(top.instanceId);
        }
      }
    for (const placements of player.strategyZones)
      for (const { card } of placements) noteChanges(card.instanceId);
    threat[player.id] = getThreat(state, player.id);
    totalCounterPower[player.id] = counterPowerOf(state, player);
    const monster =
      player.invadingMonsterZone[player.invadingMonsterZone.length - 1];
    monsterRank[player.id] = monster ? getRank(state, monster) : null;
    if (monster) noteChanges(monster.instanceId);
  }
  const mechaCheck: Record<string, number> = {};
  const discardCheck: Record<string, DiscardNeed> = {};
  for (const card of state.players.find((p) => p.id === bottom)?.hand ?? []) {
    const needed = mechaCheckNeeded(state, bottom, card.instanceId);
    if (needed !== null) mechaCheck[card.instanceId] = needed;
    const discard = discardNeeded(state, bottom, card.instanceId);
    if (discard !== null) discardCheck[card.instanceId] = discard;
  }
  return {
    bottom,
    top: bottom === "P1" ? "P2" : "P1",
    view,
    counterPower,
    threat,
    totalCounterPower,
    monsterRank,
    changes,
    openHand,
    mechaCheck,
    discardCheck,
  };
}
