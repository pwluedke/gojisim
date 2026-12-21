import type { GameState, PlayerId } from "@gojisim/engine";
import { cardTraits } from "./cardTraits";

/**
 * Bot-learning item 4B (Paul, Dec 19): hashed features of one candidate move, for the learned
 * move prior (`learnedPriors`). A move is read from its search key (`actionKey`: type, card id,
 * zone or strategy zone, choice kind) plus a little public context from the mover's side: the
 * phase, turn, rages, hand size and both monsters' zones. Each feature is a string hashed into
 * `BUCKETS` slots, so the weights are a flat array and scoring is a few array reads.
 */
export const BUCKETS = 1 << 14;

/** FNV-1a, 32-bit, folded into `BUCKETS`. */
export function bucket(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) & (BUCKETS - 1);
}

const band = (n: number, edges: readonly number[]): number => {
  let i = 0;
  while (i < edges.length && n >= edges[i]!) i++;
  return i;
};

/** The public context of a decision from the mover's side, as short strings. */
export function contextOf(state: GameState, mover: PlayerId): string[] {
  const me = state.players.find((p) => p.id === mover);
  const them = state.players.find((p) => p.id !== mover);
  if (!me || !them) return [];
  return [
    `ph${state.phase}`,
    `t${band(state.turn, [3, 5, 8, 12, 16])}`,
    `r${Math.min(me.rage, 6)}`,
    `or${Math.min(them.rage, 6)}`,
    `h${Math.min(me.hand.length, 8)}`,
    `mz${me.monsterPosition ?? 0}`,
    `oz${them.monsterPosition ?? 0}`,
    `own${state.turnPlayer === mover ? 1 : 0}`,
  ];
}

/** The parts of a move key: type, card id, and the rest (zone, strategy zone, choice detail). */
export function partsOf(key: string): {
  type: string;
  card: string;
  rest: string;
} {
  const [type = "", second = "", ...more] = key.split(":");
  if (type === "choose")
    return { type: `choose:${second}`, card: "", rest: more.join(":") };
  return {
    type,
    card: /^\d+$/.test(second) ? second : "",
    rest: more.join(":"),
  };
}

/**
 * The hashed features of one move: the move alone, its card's type, rank and traits (`cardTraits`),
 * its type and traits with each context string, and its zone detail. With `withCards`, also its card number (alone, with its
 * zone detail, and with each context string). Off by default: weights keyed by card numbers would
 * show which cards were in the training decks (Monarch, Dec 20), so the card ids inside a key
 * (a choice's card, a cost or under card) are taken out of the zone detail too.
 */
export function featuresOf(
  state: GameState,
  mover: PlayerId,
  key: string,
  context: readonly string[] = contextOf(state, mover),
  withCards = false,
): number[] {
  return featureStrings(state, mover, key, context, withCards).map(bucket);
}

/** The feature strings behind `featuresOf`, before hashing (the privacy test reads these). */
export function featureStrings(
  state: GameState,
  mover: PlayerId,
  key: string,
  context: readonly string[] = contextOf(state, mover),
  withCards = false,
): string[] {
  const parts = partsOf(key);
  const { type } = parts;
  // A choice names its card inside the rest (`card123@P2:8`): its type and rank are public.
  const card = parts.card || (/card(\d+)/.exec(parts.rest)?.[1] ?? "");
  // A choice's key also carries its ability id (`EBP01-064#choose`), which is a card number: left
  // out too.
  const rest = withCards
    ? parts.rest
    : (type.startsWith("choose:")
        ? parts.rest.split(":").slice(1).join(":")
        : parts.rest
      ).replace(/(card|cost|under)\d+/g, "$1");
  const data = card ? state.cards[card] : undefined;
  const num = withCards ? (data?.deckCardNumber ?? "") : "";
  const kind = data?.type ?? "";
  const rank = data?.rank ?? -1;
  const out = [
    `T|${type}`,
    `TR|${type}|${rest}`,
    `TK|${type}|${kind}`,
    `TRk|${type}|${rank}`,
  ];
  if (num) {
    out.push(`C|${type}|${num}`, `CR|${type}|${num}|${rest}`);
    for (const c of context) out.push(`Cc|${type}|${num}|${c}`);
  }
  for (const c of context) {
    out.push(`Tc|${type}|${c}`, `TKc|${type}|${kind}|${c}`);
  }
  // What the card does (Dec 21): each trait alone, and with each context string.
  for (const t of data ? cardTraits(data) : []) {
    out.push(`X|${type}|${t}`);
    for (const c of context) out.push(`Xc|${type}|${t}|${c}`);
  }
  return out;
}
