import type { Card } from "@gojisim/cards";

/**
 * Bot-learning option 1 (Paul, Dec 21): what a card does, for the learned move prior, in terms so
 * many cards share that they name none: its power band, rank, invasion icon and keywords. Never a
 * card number, ability id, name or trait (Monarch, Dec 20: the weights ship, the decks don't).
 */

/** The keywords read from a card's text. Its other bracketed words are names and traits: left out. */
export const KEYWORDS = [
  "awakening",
  "base",
  "burst",
  "destroy",
  "dominate",
  "enter",
  "evolution",
  "invade",
  "invading",
  "opponent-turn",
  "overlord",
  "rage",
  "resonance",
  "revenge",
  "your-turn",
] as const;

const BANDS: Record<string, readonly number[]> = {
  Battle: [2000, 4000, 6000, 8000],
  Monster: [10000, 20000, 30000, 36000],
};

const cache = new WeakMap<Card, string[]>();

/** One card's traits as short strings, each on its own (never joined, which could name a card). */
export function cardTraits(card: Card): string[] {
  let out = cache.get(card);
  if (out) return out;
  out = [];
  const power = card.counterOrThreat;
  const edges = BANDS[card.type];
  if (edges && power !== null)
    out.push(`p${card.type}${edges.filter((e) => power >= e).length}`);
  if (card.rank !== null) out.push(`k${card.type}${card.rank}`);
  if (card.invadeZones !== null) out.push(`i${card.invadeZones}`);
  const text = card.text
    .toLowerCase()
    .replaceAll("opponents-turn", "opponent-turn");
  for (const k of KEYWORDS)
    if (text.includes(`[${k}]`) || text.includes(`[${k}-`)) out.push(`w${k}`);
  cache.set(card, out);
  return out;
}
