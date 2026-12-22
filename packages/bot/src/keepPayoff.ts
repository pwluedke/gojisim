import { getCardAbilities, getCardTraits } from "@gojisim/cards";
import type {
  Action,
  CardInstance,
  GameState,
  PlayerId,
} from "@gojisim/engine";
import { winsNow } from "./cardRules";
import { counterOnly } from "./rules";
import type { Decklist } from "./types";
import { rulesNameOf } from "./rulesName";

type Json = Record<string, unknown>;
type Card = Decklist["mainDeck"][number];

/**
 * #503b (`keepPayoff`, Paul Dec 15 via Monarch; an every-deck rule from the SpaceG plan's rules 5
 * and 7 and the Tangler plan's rule 6): a payoff card isn't paid for an invasion, discarded for
 * rage or picked for a discard cost while another card can pay, unless that payment wins now.
 *
 * A payoff card is:
 * 1. a counter-only strategy (play rule 4's test, `counterOnly`: its only effects add counter
 *    power), such as God of Destruction's Counterattack EBP02-072 or Godzilla vs. Destoroyah
 *    EBP01-062; or
 * 2. the last copy you can still get (your decklist's count minus every copy you've seen, #483) of
 *    a card that a counter-only strategy in your decklist names in its condition, while that
 *    condition isn't met on your field: a Destoroyah battle card for Godzilla vs. Destoroyah.
 */

/** A condition's card filter on your own zones (`count: {owner: you, area: zones, ...}`). */
interface ZoneFilter {
  type?: string;
  traits?: string[];
  name?: string;
  value: number;
}

function zoneFilters(card: Card): ZoneFilter[] {
  const out: ZoneFilter[] = [];
  for (const ability of getCardAbilities(card.deckCardNumber).abilities) {
    const condition = (ability as unknown as Json)["condition"] as
      Json | undefined;
    const count = condition?.["count"] as Json | undefined;
    if (
      count?.["owner"] !== "you" ||
      count["area"] !== "zones" ||
      condition?.["op"] !== ">=" ||
      typeof condition["value"] !== "number"
    )
      continue;
    out.push({
      ...(typeof count["type"] === "string" ? { type: count["type"] } : {}),
      ...(Array.isArray(count["traits"])
        ? { traits: count["traits"] as string[] }
        : {}),
      ...(typeof count["name"] === "string" ? { name: count["name"] } : {}),
      value: condition["value"],
    });
  }
  return out;
}

function matches(card: Card | undefined, filter: ZoneFilter): boolean {
  if (!card) return false;
  if (filter.type && card.type !== filter.type) return false;
  if (filter.name && rulesNameOf(card) !== filter.name) return false;
  if (filter.traits) {
    const traits = getCardTraits(card);
    if (!filter.traits.every((t) => traits.includes(t))) return false;
  }
  return true;
}

/** The instance ids of the payoff cards in your hand now. */
export function payoffCards(
  state: GameState,
  me: PlayerId,
  own: Decklist | undefined,
): Set<string> {
  const player = state.players.find((p) => p.id === me);
  const kept = new Set<string>();
  if (!player) return kept;
  const dataOf = (c: CardInstance | undefined) =>
    c ? (state.cards[c.cardId] as Card | undefined) : undefined;
  // 1. Counter-only strategies.
  for (const c of player.hand)
    if (counterOnly(dataOf(c))) kept.add(c.instanceId);
  if (!own) return kept;
  // 2. The last gettable copy of a card a payoff in your decklist names, while it's short.
  const filters = own.mainDeck
    .filter((c) => counterOnly(c))
    .flatMap(zoneFilters);
  if (filters.length === 0) return kept;
  const onField = (filter: ZoneFilter) =>
    Object.values(player.zones).reduce(
      (n, stacks) =>
        n +
        stacks.filter((stack) => matches(dataOf(stack.at(-1)), filter)).length,
      0,
    );
  const seenOf = (number: string) =>
    [
      ...player.hand,
      ...player.discard,
      ...player.invadingMonsterZone,
      ...Object.values(player.zones).flat(2),
    ].filter((c) => dataOf(c)?.deckCardNumber === number).length;
  for (const filter of filters) {
    if (onField(filter) >= filter.value) continue;
    const byNumber = new Map<string, CardInstance[]>();
    for (const c of player.hand) {
      const data = dataOf(c);
      if (!data || !matches(data, filter)) continue;
      byNumber.set(data.deckCardNumber, [
        ...(byNumber.get(data.deckCardNumber) ?? []),
        c,
      ]);
    }
    // The copies of every matching card you hold, against those still to come.
    const held = [...byNumber.values()].flat();
    const toCome = [...byNumber.keys()].reduce(
      (n, number) =>
        n +
        own.mainDeck.filter((c) => c.deckCardNumber === number).length -
        seenOf(number),
      0,
    );
    if (held.length === 1 && toCome <= 0) kept.add(held[0]!.instanceId);
  }
  return kept;
}

/**
 * The root's kills: invasions and rage discards paid with a payoff card (an invasion that wins
 * now stays), and at a discard cost (5.7.1), picks of a payoff card, while another card can pay.
 */
export function keepPayoffDead(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  own: Decklist | undefined,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  if (!player) return [];
  const kept = payoffCards(state, me, own);
  if (kept.size === 0) return [];
  const choice = state.pendingChoice;
  if (choice) {
    if (choice.player !== me || !choice.rule.startsWith("5.7")) return [];
    const picks = actions.filter(
      (a) =>
        a.type === "choose" &&
        player.hand.some((h) => h.instanceId === a.optionId),
    );
    const payoff = picks.filter(
      (a) => a.type === "choose" && kept.has(a.optionId),
    );
    return payoff.length < picks.length ? payoff : [];
  }
  if (state.turnPlayer !== me) return [];
  const pays = (type: "invade" | "gainRage") =>
    actions.filter((a) => a.type === type);
  const dead: Action[] = [];
  for (const type of ["invade", "gainRage"] as const) {
    const all = pays(type);
    const payoff = all.filter(
      (a) =>
        (a.type === "invade" || a.type === "gainRage") &&
        kept.has(a.cardInstanceId) &&
        !(a.type === "invade" && winsNow(state, a, me)),
    );
    // An invasion needs another payer; a rage discard is never needed, so it always goes.
    if (type === "gainRage" || payoff.length < all.length) dead.push(...payoff);
  }
  return dead;
}
