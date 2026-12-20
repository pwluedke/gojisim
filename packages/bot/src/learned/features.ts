import type { GameState, PlayerId } from "@gojisim/engine";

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
 * The hashed features of one move: the move alone, its card, its card with each context string,
 * its type with each context string, and its zone detail.
 */
export function featuresOf(
  state: GameState,
  mover: PlayerId,
  key: string,
  context: readonly string[] = contextOf(state, mover),
): number[] {
  const { type, card, rest } = partsOf(key);
  const data = card ? state.cards[card] : undefined;
  const num = data?.deckCardNumber ?? "";
  const kind = data?.type ?? "";
  const rank = data?.rank ?? -1;
  const out = [
    bucket(`T|${type}`),
    bucket(`TR|${type}|${rest}`),
    bucket(`TK|${type}|${kind}`),
    bucket(`TRk|${type}|${rank}`),
  ];
  if (num) {
    out.push(bucket(`C|${type}|${num}`), bucket(`CR|${type}|${num}|${rest}`));
    for (const c of context) out.push(bucket(`Cc|${type}|${num}|${c}`));
  }
  for (const c of context) {
    out.push(bucket(`Tc|${type}|${c}`), bucket(`TKc|${type}|${kind}|${c}`));
  }
  return out;
}
