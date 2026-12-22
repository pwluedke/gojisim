import { z } from "zod";

export const CARD_TYPES = [
  "Monster",
  "Battle",
  "Strategy",
  "Rage",
  "Token",
] as const;

export const CARD_COLORS = ["Red", "Blue", "Green", "White"] as const;

export const CardTypeSchema = z.enum(CARD_TYPES);

export const CardColorSchema = z.enum(CARD_COLORS);

export const CardSchema = z.strictObject({
  /** Numeric id on godzillatcgdb.com (`/card/<id>`). */
  id: z.number().int().positive(),
  /** Printed card number as the site displays it, e.g. `EBP01-030`, `EBP01-030+`. */
  cardNumber: z.string().min(1),
  /** `cardNumber` without trailing `+` parallel markers. */
  baseCardNumber: z.string().min(1),
  isParallel: z.boolean(),
  /** Site id of the print this one is a version of; `null` for a base print. */
  parentId: z.number().int().positive().nullable(),
  /**
   * Card number the 4-copy deck limit counts against (rule 6.1.1.4): the base print's number
   * without `+`, `++`, ` (Foil)` or ` (Alt)`. Every print of one card shares this value.
   */
  deckCardNumber: z.string().min(1),
  /** The name printed on this print, for display. Rules read `rulesNameOf` instead. */
  name: z.string().min(1),
  /**
   * The card's name for the rules, set at load (`withRulesNames`) only where it differs from the
   * printed name: a parallel printed under another name is the same card (rule 6.1.1.4, same card
   * number), so it has its base print's name for every rule that reads names (EBP05-062++
   * Noriko Shikishima: "This card is treated as Gravity Beam by the rules").
   */
  rulesName: z.string().min(1).optional(),
  /** Set code, e.g. `EBP01`, `PR`, `RAGE`. */
  set: z.string().min(1),
  /** Empty for colorless (blank) cards such as Rage cards. */
  colors: z.array(CardColorSchema),
  type: CardTypeSchema,
  /**
   * Traits as printed, in the site's spelling after `trait-spellings.json` (e.g.
   * `["Rodan", "Weapon"]`); empty for cards with none. Use `getCardTraits` for the traits in force
   * after errata.
   */
  traits: z.array(z.string().min(1)),
  rank: z.number().int().nullable(),
  /** Threat on Monster cards, Counter Power on Battle cards. */
  counterOrThreat: z.number().int().nullable(),
  invadeZones: z.number().int().nullable(),
  rarity: z.string().min(1),
  movie: z.string().min(1).nullable(),
  text: z.string(),
  notes: z.string().min(1).nullable(),
  imageUrl: z.url(),
  /** Label/value pairs from the site that have no field above. */
  unknownFields: z.record(z.string(), z.string()),
});

export type Card = z.infer<typeof CardSchema>;

/** A card's name for the rules (`name` selectors, same-name counts, the bots): its base print's. */
export function rulesNameOf(card: Pick<Card, "name" | "rulesName">): string {
  return card.rulesName ?? card.name;
}

const JAPANESE = /[\u3000-\u9fff\uff00-\uffef]/;

/**
 * Every card with its rules name (rule 6.1.1.4): each print of one card (same `deckCardNumber`)
 * takes the name of the card's base print, the print with no parent, or, when that print is a
 * Japanese one (PR-014, the root of EPR-014 Anti-Gravity Beam), the first English base print. A
 * print already named so gets no `rulesName`; a card with no English print keeps its own name.
 */
export function withRulesNames(cards: readonly Card[]): Card[] {
  const english = (c: Card) => !JAPANESE.test(c.name);
  const family = new Map<string, Card[]>();
  for (const c of cards) {
    const list = family.get(c.deckCardNumber) ?? [];
    list.push(c);
    family.set(c.deckCardNumber, list);
  }
  const names = new Map<string, string>();
  for (const [number, prints] of family) {
    const base =
      prints.find((c) => c.parentId === null && english(c)) ??
      prints.find((c) => !c.isParallel && english(c)) ??
      prints.find((c) => c.parentId === null);
    if (base) names.set(number, base.name);
  }
  return cards.map((c) => {
    const name = names.get(c.deckCardNumber);
    if (!name || name === c.name) {
      if (c.rulesName === undefined) return c;
      const { rulesName: _drop, ...rest } = c;
      return rest;
    }
    return c.rulesName === name ? c : { ...c, rulesName: name };
  });
}

export type CardType = z.infer<typeof CardTypeSchema>;

export type CardColor = z.infer<typeof CardColorSchema>;

export const CardListSchema = z.array(CardSchema);

/** Hand-entered card ids start here, far above the site's own ids, so they never collide. */
export const MANUAL_CARD_ID_START = 900001;

/**
 * Cards entered by hand (`manual-cards.json`) because godzillatcgdb.com doesn't list them yet,
 * each with where its data came from (as for hand-entered errata, decision 27). The scraper adds
 * them to `cards.json` until the site lists the same card number.
 */
export const ManualCardsSchema = z.array(
  z.strictObject({
    card: CardSchema.extend({
      id: z.number().int().min(MANUAL_CARD_ID_START),
    }),
    source: z.strictObject({
      /** The official card image the data was transcribed from. */
      image: z.url(),
      /** The same image's path in Decklog (`card_image_path` + this). */
      decklogImage: z.string().min(1),
      /** Who transcribed it, and when. */
      transcribedBy: z.string().min(1),
      /** The recorded source file in `data/sources/`. */
      file: z.string().min(1),
    }),
  }),
);

export type ManualCards = z.infer<typeof ManualCardsSchema>;

/**
 * Adds hand-entered cards to scraped cards. A manual card whose card number the site now lists is
 * left out (the site's print wins) and returned in `nowOnSite`, so it can be removed from
 * `manual-cards.json`.
 */
export function mergeManualCards(
  scraped: readonly Card[],
  manual: ManualCards,
): { cards: Card[]; nowOnSite: string[] } {
  const numbers = new Set(scraped.map((c) => c.cardNumber));
  const nowOnSite = manual
    .filter((m) => numbers.has(m.card.cardNumber))
    .map((m) => m.card.cardNumber);
  return {
    cards: [
      ...scraped,
      ...manual
        .filter((m) => !numbers.has(m.card.cardNumber))
        .map((m) => m.card),
    ],
    nowOnSite,
  };
}

/** Manual corrections applied after scraping, keyed by card id. */
export const CardOverridesSchema = z.record(
  z.string().regex(/^\d+$/),
  CardSchema.omit({ id: true })
    .partial()
    .extend({ reason: z.string().min(1) }),
);

export type CardOverrides = z.infer<typeof CardOverridesSchema>;

/** Corrections to the site's trait spelling, keyed by the site's spelling. Applied after scraping. */
export const TraitSpellingsSchema = z.record(
  z.string().min(1),
  z.strictObject({ spelling: z.string().min(1), reason: z.string().min(1) }),
);

export type TraitSpellings = z.infer<typeof TraitSpellingsSchema>;

/** Strips parallel and finish markers: `EBP01-030++` and `ESD01-002 (Foil)` -> base numbers. */
export function stripPrintMarkers(cardNumber: string): string {
  return cardNumber.replace(/ \((Foil|Alt)\)$/, "").replace(/\++$/, "");
}

/**
 * Splits a comma-separated trait list into trait names, dropping any 《》 brackets.
 * The site stores traits as one comma-separated string, e.g. `"Ebirah, Final Wars"`.
 */
export function parseTraits(trait: string | null): string[] {
  return (trait ?? "")
    .split(",")
    .map((t) => t.replace(/[《》]/g, "").trim())
    .filter((t) => t.length > 0);
}

/**
 * Corrections to scraped card text, keyed by `deckCardNumber` (Q12). Each `from` is replaced by
 * `to` in every print of the card whose text contains it. Applied after scraping.
 */
export const TextOverridesSchema = z.record(
  z.string().min(1),
  z
    .array(
      z.strictObject({
        from: z.string().min(1),
        to: z.string(),
        reason: z.string().min(1),
      }),
    )
    .min(1),
);

export type TextOverrides = z.infer<typeof TextOverridesSchema>;

/** Applies `text-overrides.json` to every print of each listed card (Q12). */
export function applyTextOverrides(
  cards: Card[],
  overrides: TextOverrides,
): Card[] {
  return cards.map((card) => {
    const fixes = overrides[card.deckCardNumber];
    if (!fixes) return card;
    const text = fixes.reduce(
      (current, fix) => current.split(fix.from).join(fix.to),
      card.text,
    );
    return text === card.text ? card : { ...card, text };
  });
}
