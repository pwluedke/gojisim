import {
  type Card,
  getCardAbilities,
  getCardText,
  getCardTraits,
} from "@gojisim/cards";

/**
 * The Deckbuilder's card pool and filters (#157). The pool is every English print of a monster,
 * battle or strategy card (Tokens and rage cards aren't deck cards), one entry per deck card
 * number with its prints as the art choice. Filtering runs in memory; the filters round-trip
 * through the URL so a filtered view can be shared.
 */

export type DeckCardType = "Monster" | "Battle" | "Strategy";
export const CARD_TYPES: readonly DeckCardType[] = [
  "Monster",
  "Battle",
  "Strategy",
];

export interface PoolEntry {
  /** The number a deck list uses (`ESD01-001`); every print of the card shares it. */
  deckCardNumber: string;
  /** The base print: its name, text, rank, traits and colors stand for the card. */
  card: Card;
  /** Every English print, the base first, then the parallels by card number (the art choice). */
  prints: Card[];
  /** Lowercased name, text and traits, for the search box. */
  search: string;
  keywords: string[];
}

const english = (c: Card) => c.unknownFields["Language"] === undefined;
const deckType = (c: Card): c is Card & { type: DeckCardType } =>
  (CARD_TYPES as readonly string[]).includes(c.type);

/** A card's keywords and gates from its ability data (Burst, Evolution, Awakening …). */
export function keywordsOf(deckCardNumber: string): string[] {
  const found = new Set<string>();
  for (const ability of getCardAbilities(deckCardNumber)
    .abilities as unknown as Record<string, unknown>[]) {
    const keyword = ability["keyword"] as { name?: string } | undefined;
    if (ability["kind"] === "keyword" && keyword?.name) found.add(keyword.name);
    for (const gate of (ability["gates"] as { gate?: string }[] | undefined) ??
      [])
      if (gate.gate) found.add(gate.gate);
  }
  return [...found].sort();
}

/** The pool from the full card list. */
export function buildPool(cards: readonly Card[]): PoolEntry[] {
  const byNumber = new Map<string, Card[]>();
  for (const c of cards) {
    if (!english(c) || !deckType(c) || getCardTraits(c).includes("Token"))
      continue;
    const prints = byNumber.get(c.deckCardNumber) ?? [];
    prints.push(c);
    byNumber.set(c.deckCardNumber, prints);
  }
  const entries: PoolEntry[] = [];
  for (const [deckCardNumber, prints] of byNumber) {
    prints.sort(
      (a, b) =>
        Number(a.parentId !== null) - Number(b.parentId !== null) ||
        a.cardNumber.localeCompare(b.cardNumber),
    );
    const card = prints[0] as Card;
    entries.push({
      deckCardNumber,
      card,
      prints,
      search: [
        card.name,
        getCardText(card).text,
        ...getCardTraits(card),
        deckCardNumber,
      ]
        .join("\n")
        .toLowerCase(),
      keywords: keywordsOf(deckCardNumber),
    });
  }
  return entries.sort((a, b) =>
    a.deckCardNumber.localeCompare(b.deckCardNumber, "en", { numeric: true }),
  );
}

export interface CardFilter {
  q: string;
  sets: string[];
  colors: string[];
  types: DeckCardType[];
  rankMin: number | null;
  rankMax: number | null;
  trait: string;
  keyword: string;
  /** #158: a movie title, or `NO_MOVIE` for cards without one. */
  movie: string;
  /** #447: the invasion icon (1-step or 2-step, 6.1.1.2.2); "" any. */
  invasion: InvasionFilter;
  /** #452: the list's order: "" by card number (the pool's order), "rank" by rank then number. */
  sort: CardSort;
}

/** #452: the card list's orders besides card number. */
export const CARD_SORTS = ["rank"] as const;
export type CardSort = "" | (typeof CARD_SORTS)[number];

/** #447: the Invasion filter's values: a card's invasion icon (`invadeZones`). #450: every deck
 * card has one (2.8), so there's no "none". */
export const INVASION_FILTERS = ["1", "2"] as const;
export type InvasionFilter = "" | (typeof INVASION_FILTERS)[number];

/** The Movie filter's entry for cards whose data names no movie. */
export const NO_MOVIE = "No movie";

/** A card's movie for the filter. */
export const movieOf = (entry: PoolEntry) =>
  entry.card.movie?.trim() || NO_MOVIE;

export const NO_FILTER: CardFilter = {
  q: "",
  sets: [],
  colors: [],
  types: [],
  rankMin: null,
  rankMax: null,
  trait: "",
  keyword: "",
  movie: "",
  invasion: "",
  sort: "",
};

/** The set a card belongs to for the filter: its deck card number's prefix (`EBP01`). */
export const setOf = (entry: PoolEntry) =>
  entry.deckCardNumber.split("-")[0] ?? "";

/**
 * Sets hidden until someone ticks them in the Set filter (spoilers): with no set ticked, their
 * cards aren't listed. Ticking one shows it, and `?set=<set>` shares that view. None now: Set 5
 * (EBP05) is shown by default since Dec 18 (Paul), all its cards playable; the next new set can
 * go here.
 */
export const SPOILER_SETS: readonly string[] = [];

/**
 * The entries every filter accepts (they combine; an empty filter accepts everything except the
 * spoiler sets' cards).
 */
export function applyFilter(
  pool: readonly PoolEntry[],
  f: CardFilter,
): PoolEntry[] {
  const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // #518: several traits, comma separated, each one required (case and spaces ignored).
  const traits = f.trait
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  const shown = pool.filter((e) => {
    const c = e.card;
    if (words.some((w) => !e.search.includes(w))) return false;
    if (f.sets.length > 0 && !f.sets.includes(setOf(e))) return false;
    if (f.sets.length === 0 && SPOILER_SETS.includes(setOf(e))) return false;
    if (
      f.colors.length > 0 &&
      !c.colors.some((color) => f.colors.includes(color))
    )
      return false;
    if (f.types.length > 0 && !f.types.includes(c.type as DeckCardType))
      return false;
    if (f.rankMin !== null && (c.rank === null || c.rank < f.rankMin))
      return false;
    if (f.rankMax !== null && (c.rank === null || c.rank > f.rankMax))
      return false;
    if (traits.length > 0) {
      const own = getCardTraits(c).map((t) => t.toLowerCase());
      if (traits.some((t) => !own.includes(t))) return false;
    }
    if (f.keyword && !e.keywords.includes(f.keyword)) return false;
    if (f.movie && movieOf(e).toLowerCase() !== f.movie.trim().toLowerCase())
      return false;
    if (f.invasion && c.invadeZones !== Number(f.invasion)) return false;
    return true;
  });
  // #452: by rank, ties in card number order (the pool's; the sort is stable). No rank goes last.
  if (f.sort === "rank")
    shown.sort(
      (a, b) =>
        (a.card.rank ?? Number.POSITIVE_INFINITY) -
        (b.card.rank ?? Number.POSITIVE_INFINITY),
    );
  return shown;
}

/** The values each filter can take, from the pool (sorted). */
export function facets(pool: readonly PoolEntry[]) {
  const sets = new Set<string>();
  const colors = new Set<string>();
  const traits = new Set<string>();
  const keywords = new Set<string>();
  const movies = new Set<string>();
  for (const e of pool) {
    sets.add(setOf(e));
    for (const c of e.card.colors) colors.add(c);
    for (const t of getCardTraits(e.card)) traits.add(t);
    for (const k of e.keywords) keywords.add(k);
    movies.add(movieOf(e));
  }
  const sorted = (s: Set<string>) =>
    [...s].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  return {
    sets: sorted(sets),
    colors: sorted(colors),
    traits: sorted(traits),
    keywords: sorted(keywords),
    movies: sorted(movies),
  };
}

/** The filter as URL search params (only what's set), so a filtered view can be shared. */
export function filterToQuery(f: CardFilter): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.sets.length) p.set("set", f.sets.join(","));
  if (f.colors.length) p.set("color", f.colors.join(","));
  if (f.types.length) p.set("type", f.types.join(","));
  if (f.rankMin !== null) p.set("rankMin", String(f.rankMin));
  if (f.rankMax !== null) p.set("rankMax", String(f.rankMax));
  if (f.trait.trim()) p.set("trait", f.trait.trim());
  if (f.keyword) p.set("keyword", f.keyword);
  if (f.movie.trim()) p.set("movie", f.movie.trim());
  if (f.invasion) p.set("invasion", f.invasion);
  if (f.sort) p.set("sort", f.sort);
  return p.toString();
}

/** The filter from URL search params; unknown or bad values are ignored. */
export function filterFromQuery(query: string): CardFilter {
  const p = new URLSearchParams(query);
  const list = (key: string) =>
    (p.get(key) ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  const rank = (key: string) => {
    const n = Number(p.get(key));
    return p.has(key) && Number.isInteger(n) && n >= 0 && n <= 30 ? n : null;
  };
  return {
    q: p.get("q") ?? "",
    sets: list("set"),
    colors: list("color"),
    types: list("type").filter((t): t is DeckCardType =>
      (CARD_TYPES as readonly string[]).includes(t),
    ),
    rankMin: rank("rankMin"),
    rankMax: rank("rankMax"),
    trait: p.get("trait") ?? "",
    keyword: p.get("keyword") ?? "",
    movie: p.get("movie") ?? "",
    invasion: (INVASION_FILTERS as readonly string[]).includes(
      p.get("invasion") ?? "",
    )
      ? (p.get("invasion") as InvasionFilter)
      : "",
    sort: (CARD_SORTS as readonly string[]).includes(p.get("sort") ?? "")
      ? (p.get("sort") as CardSort)
      : "",
  };
}
