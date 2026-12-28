import { z } from "zod";
import ebp01 from "../data/abilities/EBP01.json";
import ebp02 from "../data/abilities/EBP02.json";
import ebp03 from "../data/abilities/EBP03.json";
import ebp04 from "../data/abilities/EBP04.json";
import ebp05 from "../data/abilities/EBP05.json";
import esc01 from "../data/abilities/ESC01.json";
import fc01 from "../data/abilities/FC01.json";
import esd01 from "../data/abilities/ESD01.json";
import esd02 from "../data/abilities/ESD02.json";
import esd03 from "../data/abilities/ESD03.json";
import esd04 from "../data/abilities/ESD04.json";
import esd05 from "../data/abilities/ESD05.json";
import pr from "../data/abilities/PR.json";

/**
 * Card ability data (docs/abilities/format.md, the M4 contract). Every type of the format is in
 * the schema, M12 rows included, so the data format stays stable; the engine throws
 * `not implemented: <effect>` for parts it doesn't run yet.
 */

export const ZoneSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
  z.literal(8),
]);
export type Zone = z.infer<typeof ZoneSchema>;

export const OpSchema = z.enum(["<", "<=", "=", "!=", ">=", ">"]);
export type Op = z.infer<typeof OpSchema>;

/** A player relative to the ability's master. */
export const PlayerRefSchema = z.enum(["you", "opponent", "any"]);
export type PlayerRef = z.infer<typeof PlayerRefSchema>;

/** The player an effect acts on. */
export const EffectPlayerSchema = z.enum(["you", "opponent", "each"]);
export type EffectPlayer = z.infer<typeof EffectPlayerSchema>;

export const PhaseSchema = z.enum(["start", "main", "counter", "end"]);
export type Phase = z.infer<typeof PhaseSchema>;

export const WhoseSchema = z.enum(["yours", "opponents"]);

/** Last known information of a card bound with `as` (10.10). */
export const ValueRefSchema = z.strictObject({
  ref: z.string().min(1),
  field: z.enum(["rank", "counterPower", "threat"]),
});
export type ValueRef = z.infer<typeof ValueRefSchema>;

const ZoneAnchorSchema = z.union([
  z.enum(["this", "yourMonster", "opponentMonster"]),
  z.strictObject({ bound: z.string().min(1) }),
]);

/** A set of zones. `unoccupied` never includes the own monster's zone (Q5). */
export const ZoneSetSchema = z.union([
  z.array(ZoneSchema).min(1),
  z.strictObject({
    /**
     * C3: `sameNumberAs` is the zone with the anchor's number on each field; `atOrBefore` the
     * zones numbered at most the anchor's (4.4.5.3).
     */
    relation: z.enum([
      "adjacentTo",
      "sameColumnAs",
      "inFrontOf",
      "behind",
      "sameNumberAs",
      "atOrBefore",
      /** C3: the zones beside it in its row (4.4.5.2, 4.4.5.5), not in front or behind. */
      "horizontallyAdjacentTo",
      /**
       * The zone on the anchor's field numbered 1 toward its owner's monster (+1 when the monster
       * is in a higher zone, -1 when lower); none when the monster is in the anchor's zone.
       */
      "oneTowardMonster",
      /** The anchor's own field's zone numbered 1 lower (none below zone 1); not 4.4.5.1's behind. */
      "oneLowerThan",
    ]),
    of: ZoneAnchorSchema,
    includeSelf: z.boolean().optional(),
    /** Only the zones without a card that aren't their owner's monster's zone (Q5). */
    unoccupied: z.boolean().optional(),
  }),
  z.enum(["unoccupied", "any"]),
  /** C3: the zones numbered like the ranks of the cards bound with `as` (EBP03-073). */
  z.strictObject({ ranksOf: z.string().min(1) }),
]);
export type ZoneSet = z.infer<typeof ZoneSetSchema>;

export const SelectorSchema = z.strictObject({
  owner: PlayerRefSchema,
  area: z.enum([
    "zones",
    "hand",
    "deck",
    "discard",
    "strategy",
    "monster",
    "monsterDeck",
    "under",
    "bound",
  ]),
  this: z.literal(true).optional(),
  /** Excludes the source card (Q6). */
  other: z.literal(true).optional(),
  /**
   * Not a card bound under any of these names (ESD03-008: "destroy all other battle cards" than
   * the ones each player chose to keep).
   */
  notBound: z.array(z.string().min(1)).min(1).optional(),
  type: z.enum(["Monster", "Battle", "Strategy"]).optional(),
  name: z.string().min(1).optional(),
  /** Every listed trait must be present. */
  traits: z.array(z.string().min(1)).min(1).optional(),
  keyword: z.string().min(1).optional(),
  /** Any listed color matches. */
  colors: z
    .array(z.enum(["Red", "Blue", "Green", "White"]))
    .min(1)
    .optional(),
  /** C4: none of the listed colors ("non-red"). */
  notColors: z
    .array(z.enum(["Red", "Blue", "Green", "White"]))
    .min(1)
    .optional(),
  rank: z
    .strictObject({
      op: OpSchema,
      /** A number, a bound card's value, or a zone number (EBP05-045: "equal to the number of
       * the zone this card occupies"). */
      value: z.union([
        z.number().int(),
        ValueRefSchema,
        z.strictObject({ zoneOf: z.enum(["this", "yourMonster"]) }),
      ]),
      /** Compare the printed ("original") rank, not the modified one (EBP05-045, 10.8.1). */
      printed: z.literal(true).optional(),
    })
    .optional(),
  zones: ZoneSetSchema.optional(),
  /** Threat of a monster card (its player's threat while it is the invading monster). */
  threat: z.strictObject({ op: OpSchema, value: z.number().int() }).optional(),
  /** Counter power of a battle card, through the 10.8.1 layers. */
  counterPower: z
    .strictObject({ op: OpSchema, value: z.number().int() })
    .optional(),
  /** Part of the card's name ("with \"MB\" in their name"). */
  nameIncludes: z.string().min(1).optional(),
  /**
   * #854 (Paul's ruling, Dec 27): this card number, any print (EBP02-046 and EBP02-046+). For
   * "the same name as this card" where another card number shares the name but isn't meant.
   */
  deckCardNumber: z.string().min(1).optional(),
  /** At least one listed trait must be present ("[gigan] or [megalon]"). */
  anyTraits: z.array(z.string().min(1)).min(1).optional(),
  /** #693: none of the listed traits ("battle cards that do not have [godzilla]", EBP05-005). */
  notTraits: z.array(z.string().min(1)).min(1).optional(),
  /** #693: the card has at least one trait, whatever it is ("a strategy card with a trait"). */
  hasTrait: z.literal(true).optional(),
  /** The number on the card's invasion icon ("a card with [invade-2]"). */
  invadeIcon: z.number().int().nonnegative().optional(),
  /** With `area: "under"`: only cards in the stack of this card ("under this card", E4). */
  stackOf: z.enum(["this", "yourMonster"]).optional(),
  /** With `area: "bound"`: the name a card was bound to with `as`. */
  bind: z.string().min(1).optional(),
});
export type Selector = z.infer<typeof SelectorSchema>;

/** An amount read from the game ("for each ..."), as opposed to a fixed number. */
const AmountReadSchema = z.union([
  /** `every`: whole groups of that many cards ("for every 5 ...", rounded down). */
  z.strictObject({
    per: SelectorSchema,
    times: z.number().int(),
    every: z.number().int().min(2).optional(),
  }),
  /** Per point of a player's rage ("for each of your opponent's [rage]"). */
  z.strictObject({ rageOf: PlayerRefSchema, times: z.number().int() }),
  /** Per rank of a player's invading monster. */
  z.strictObject({ monsterRankOf: PlayerRefSchema, times: z.number().int() }),
  /** Zones a player's monster advanced by invasion this turn (C2, 5.13.3). */
  z.strictObject({ invasionAdvancesThisTurn: PlayerRefSchema }),
  /**
   * How many cards an effect bound with `as`, by last known information (10.10): a token it
   * destroyed still counts once banished ("if you destroy 3 cards this way", ESD05-005).
   */
  z.strictObject({ boundCount: z.string().min(1) }),
  /** C4: distinct colors among the cards a selector picks, White included (EBP03-067). */
  z.strictObject({ colorsAmong: SelectorSchema, times: z.number().int() }),
  /**
   * The number of the zone this card occupies (ESD03-004, ESD05-001): its zone on the field, or
   * the zone its master's monster occupies for an invading monster card (3.2.3.1).
   */
  /** EBP05-061: "the number of the zone your monster card occupies" (`yourMonster`). */
  z.strictObject({ zoneOf: z.enum(["this", "yourMonster"]) }),
  /**
   * #693 (EBP05-044): the counter power of the closest opponent's battle card in this card's
   * column: of the two opponent zones in the column (4.4.5.4), the higher-numbered one, next to
   * the centre line (4.4.5.5.1), else the other; 0 with neither. Rulings to confirm Q46.
   */
  z.strictObject({ closestColumnCounterPower: z.literal(true) }),
  /** Per zone of a player's with no card, not counting the zone their monster occupies. */
  z.strictObject({
    unoccupiedZonesOf: PlayerRefSchema,
    times: z.number().int(),
  }),
  ValueRefSchema,
]);

export const AmountSchema = z.union([z.number().int(), AmountReadSchema]);
export type Amount = z.infer<typeof AmountSchema>;

export const CountSchema = z.union([
  /** "Exactly N"; an amount for "1 for each ..." (a count of 0 picks nothing). */
  z.strictObject({
    exact: z.union([z.number().int().positive(), AmountReadSchema]),
  }),
  z.strictObject({ upTo: z.number().int().positive() }),
  z.literal("all"),
  z.literal("anyNumber"),
]);
export type Count = z.infer<typeof CountSchema>;

export const ChooserSchema = z.enum(["you", "opponent"]);

export const GateSchema = z.discriminatedUnion("gate", [
  z.strictObject({ gate: z.literal("turn"), whose: WhoseSchema }),
  z.strictObject({ gate: z.literal("awakening"), zone: ZoneSchema }),
  /**
   * Dominate (ESD03–ESD05, Dec 4, 2026): active while your monster card is in the same zone as, or
   * a zone ahead of, your opponent's monster card (the cards' reminder text; Paul's ruling, Dec 4,
   * decision 896; the CR doesn't cover it yet).
   */
  z.strictObject({ gate: z.literal("dominate") }),
]);
export type Gate = z.infer<typeof GateSchema>;

export const TriggerSchema = z.discriminatedUnion("on", [
  z.strictObject({ on: z.literal("enter") }),
  /** `as` binds the card discarded for this invasion (8.6.1.1, T7). */
  z.strictObject({
    on: z.literal("invading"),
    as: z.string().min(1).optional(),
  }),
  z.strictObject({ on: z.literal("placedInStrategyZone") }),
  z.strictObject({
    on: z.literal("phaseBegins"),
    phase: PhaseSchema,
    whose: z.enum(["yours", "opponents", "either"]),
  }),
  /**
   * A card is destroyed (5.12, 11.3, 11.5). `what` is matched against the card's last known
   * information on the field (10.6.4.1.2); `as` binds it for the effects (10.10).
   */
  z.strictObject({
    on: z.literal("destroyed"),
    what: SelectorSchema,
    cause: z.enum(["effect", "crush", "overload"]).optional(),
    /** Whose effect destroyed it (with `cause: "effect"` or none). */
    by: PlayerRefSchema.optional(),
    /** Only a crush caused by an advance of an invasion ([invading] ... destroys, 12.3). */
    invasion: z.literal(true).optional(),
    as: z.string().min(1).optional(),
    /** Binds the cards that were under the destroyed card, now in the discard pile (EBP03-052). */
    underAs: z.string().min(1).optional(),
  }),
  /**
   * A card goes to the discard pile from a hand (5.7, 8.4.1, 8.6.1.1) or a strategy zone (7.2.3,
   * 5.12). `what` is matched against the card in the discard pile.
   */
  z.strictObject({
    on: z.literal("discarded"),
    what: SelectorSchema,
    /** `monster`: a card leaving the invading monster, as Burst's discard does (12.5.2). */
    from: z.enum(["hand", "strategy", "monster"]),
    cause: z.enum(["effect", "cost", "invasion", "rage", "burst"]).optional(),
    byOpponentEffect: z.boolean().optional(),
    /** Once per effect that discards, however many cards it discards (EBP04-052). */
    oncePerEffect: z.literal(true).optional(),
    as: z.string().min(1).optional(),
  }),
  z.strictObject({
    on: z.literal("rageChanged"),
    whose: PlayerRefSchema,
    change: z.enum(["increased", "reduced", "setToZero"]),
  }),
  z.strictObject({
    on: z.literal("cardPlayed"),
    by: PlayerRefSchema,
    what: SelectorSchema,
    /** T7: where the card was played from. */
    from: z.enum(["hand", "deck", "discard", "monsterDeck"]).optional(),
    /** T7: binds the played card. */
    as: z.string().min(1).optional(),
  }),
  /** A battle card's `repelsEndPhaseAdvance` made a player's monster retreat (7.5.2). */
  z.strictObject({
    on: z.literal("repelled"),
    /** Whose monster retreated because a battle card repelled its end phase advance. */
    whose: PlayerRefSchema,
    /** Binds the repelling battle card. */
    as: z.string().min(1).optional(),
  }),
  /** An invading monster is countered (5.15): `this` card, or a player's monster. */
  z.strictObject({
    on: z.literal("countered"),
    whose: z.union([z.literal("this"), PlayerRefSchema]),
    /** Binds the zone the monster was in when countered (6, 7 or 8, before it moves, 5.15.1.1). */
    zoneAs: z.string().min(1).optional(),
  }),
  /** An invading monster advances (5.13.1), whatever caused it; one match per zone advanced. */
  z.strictObject({
    on: z.literal("advanced"),
    whose: z.union([z.literal("this"), PlayerRefSchema]),
    toZone: ZoneSchema.optional(),
    /** It advanced into the same column as the opponent's monster (4.4.5.4). */
    intoColumnOf: z.literal("opponentMonster").optional(),
    during: PhaseSchema.optional(),
    /** What moved it: the 7.5.2 end phase advance, an invasion (8.6), or an effect (E15). */
    cause: z.enum(["endPhase", "invasion", "effect"]).optional(),
  }),
  /**
   * A monster enters a zone (5.13.1, 5.13.2, 5.15.1.1, 4.4.5.1): once per zone it moves into,
   * whatever moved it (an invasion's every step, an advance, a retreat, a counter's move behind,
   * a vertical move). `into` keeps the zones (relative to this card; on the mover's own field),
   * `traits` the moves of a monster with one of them.
   */
  z.strictObject({
    on: z.literal("monsterEntered"),
    whose: PlayerRefSchema,
    into: ZoneSetSchema.optional(),
    traits: z.array(z.string().min(1)).min(1).optional(),
  }),
  /** A player performs an invasion (5.14.1, 8.6): once per invasion action, unlike [invading]. */
  z.strictObject({
    on: z.literal("invades"),
    whose: PlayerRefSchema,
    /** The monster entered one of these zones during the invasion. */
    intoZones: z.array(ZoneSchema).min(1).optional(),
  }),
  z.strictObject({ on: z.literal("gameStarts") }),
  /**
   * A player puts a card from their discard pile into their hand (EBP04-073 "returns a card from
   * their discard pile to their hand"): once per card.
   */
  z.strictObject({
    on: z.literal("returnedToHand"),
    whose: PlayerRefSchema,
  }),
  /**
   * #693 (EBP05-046): that player draws one or more cards by an effect, of a card of `bySourceType`
   * when given; `countAs` binds how many were drawn (a number, for `boundCount`).
   */
  z.strictObject({
    on: z.literal("drew"),
    whose: PlayerRefSchema,
    bySourceType: z.enum(["Monster", "Battle", "Strategy"]).optional(),
    countAs: z.string().min(1).optional(),
  }),
  /**
   * The cards a custom handler linked (EBP04-067 and its token) are no longer all in the zones
   * they were linked in. Only the link puts this ability into standby, never an event.
   */
  z.strictObject({ on: z.literal("linkBroken") }),
  /**
   * T2 (12.7.2): this card went from the field to the discard pile, other than by overload
   * (duplicate card processing, Q17). Written as the `revenge` keyword in data.
   */
  z.strictObject({ on: z.literal("revenge") }),
  /**
   * #693 (EBP05-058): this strategy card left its strategy zone with cards under it. Fires from
   * every way out (discard at 7.2.3, destroy, check timing, an effect moving it).
   */
  z.strictObject({ on: z.literal("leftStrategyZone") }),
]);
export type Trigger = z.infer<typeof TriggerSchema>;

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { rage: PlayerRef; op: Op; value: number }
  | { zoneOf: "this" | "yourMonster" | "opponentMonster"; in: ZoneSet }
  | { count: Selector; op: Op; value: number }
  | { monsterRank: PlayerRef; op: Op; value: number }
  | { playedVia: "evolution" | "burst" | "effect" | "hand" }
  | {
      thisTurn: "invaded" | "opponentBattleDestroyed" | "thisEntered";
      whose?: PlayerRef | undefined;
    }
  | { amount: Amount; op: Op; value: number }
  | { zoneNumber: "this"; op: Op; of: "opponentMonster" }
  | { didLastStep: true };

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.strictObject({ all: z.array(ConditionSchema).min(1) }),
    z.strictObject({ any: z.array(ConditionSchema).min(1) }),
    z.strictObject({ not: ConditionSchema }),
    z.strictObject({
      rage: PlayerRefSchema,
      op: OpSchema,
      value: z.number().int(),
    }),
    z.strictObject({
      zoneOf: z.enum(["this", "yourMonster", "opponentMonster"]),
      in: ZoneSetSchema,
    }),
    z.strictObject({
      count: SelectorSchema,
      op: OpSchema,
      value: z.number().int(),
    }),
    z.strictObject({
      monsterRank: PlayerRefSchema,
      op: OpSchema,
      value: z.number().int(),
    }),
    z.strictObject({
      playedVia: z.enum(["evolution", "burst", "effect", "hand"]),
    }),
    /** C2: something happened this turn (8.6, 5.12). `whose` defaults to "you". */
    z.strictObject({
      /** `thisEntered`: this card entered its master's zones this turn (it was played, 12.2). */
      thisTurn: z.enum(["invaded", "opponentBattleDestroyed", "thisEntered"]),
      whose: PlayerRefSchema.optional(),
    }),
    /** An amount compared with a number (EBP02-079: zones advanced by invasion this turn). */
    z.strictObject({
      amount: AmountSchema,
      op: OpSchema,
      value: z.number().int(),
    }),
    /** C3: the number of this card's zone compared with the other card's (EBP04-016). */
    z.strictObject({
      zoneNumber: z.literal("this"),
      op: OpSchema,
      of: z.literal("opponentMonster"),
    }),
    z.strictObject({ didLastStep: z.literal(true) }),
  ]),
);

const DestroyTargetSchema = z.strictObject({
  select: SelectorSchema,
  count: CountSchema,
  chooser: ChooserSchema,
  /**
   * X: only the extreme cards among those selected: the lowest rank, or the leftmost / rightmost
   * from the effect's player's view (4.4.5.5). Ties go to the chooser (Q33).
   */
  order: z
    .enum(["lowestRank", "leftmost", "rightmost", "lowestZone"])
    .optional(),
  /**
   * X: with `count: "anyNumber"`, the picked cards' ranks total at most this (EBP04-024): a number,
   * or a bound card's value ("the rank of the discarded card", ESD05-002).
   */
  maxTotalRank: z
    .union([z.number().int().positive(), ValueRefSchema])
    .optional(),
});

/** Every effect may bind what it touched with `as`, for later effects of one resolution. */
const asField = { as: z.string().min(1).optional() };

export type Effect =
  | {
      effect: "destroy";
      target: z.infer<typeof DestroyTargetSchema>;
      oneByOne?: boolean | undefined;
      as?: string | undefined;
    }
  | {
      effect: "discard";
      player: EffectPlayer;
      count: Count | "hand";
      filter?: Selector | undefined;
      chooser: "you" | "opponent";
      as?: string | undefined;
    }
  | {
      effect: "discardDownTo";
      player: EffectPlayer;
      size: number;
      optional?: boolean | undefined;
      as?: string | undefined;
    }
  | {
      effect: "rage";
      player: EffectPlayer;
      delta: Amount;
      as?: string | undefined;
    }
  | {
      effect: "setRage";
      player: EffectPlayer;
      value: number | { half: "up" };
      as?: string | undefined;
    }
  | {
      effect: "search";
      player: EffectPlayer;
      filter: Selector;
      count: Count;
      reveal?: boolean | undefined;
      effects: Effect[];
      as?: string | undefined;
    }
  | {
      effect: "play";
      from: Selector["area"];
      filter: Selector;
      count: Count;
      zones?: ZoneSet | undefined;
      onTop?: Selector | undefined;
      asManyAsPossible?: boolean | undefined;
      preferEmpty?: boolean | undefined;
      ignoreRankLimit?: boolean | undefined;
      onePerZone?: boolean | undefined;
      order?: "highestRank" | undefined;
      as?: string | undefined;
    }
  | {
      effect: "addToHand";
      target: Selector;
      count?: Count | undefined;
      as?: string | undefined;
    }
  | { effect: "counter"; player: "you" | "opponent"; as?: string | undefined }
  | { effect: "shuffle"; player: EffectPlayer; as?: string | undefined }
  | {
      effect: "draw";
      player: EffectPlayer;
      count: Amount;
      as?: string | undefined;
    }
  | { effect: "placeStacksUnder"; target: Selector }
  | { effect: "playStacksFromUnder" }
  | {
      effect: "returnHandToDeck";
      player: EffectPlayer;
      as?: string | undefined;
    }
  | {
      effect: "drawUpTo";
      player: EffectPlayer;
      size: number;
      as?: string | undefined;
    }
  | {
      effect: "revealMonsterDeck";
      rank: number;
      as?: string | undefined;
    }
  | {
      effect: "moveBattle";
      target: Selector;
      to: ZoneSet;
      optional?: boolean | undefined;
      as?: string | undefined;
    }
  | {
      effect: "putOnDeck";
      target: Selector;
      where: "top" | "bottom";
      count?: Count | undefined;
      as?: string | undefined;
    }
  | {
      effect: "evolve";
      target: Selector;
      count?: "all" | undefined;
      as?: string | undefined;
    }
  | {
      effect: "chooseZone";
      owner: "you" | "opponent";
      zones?: ZoneSet | undefined;
      as: string;
    }
  | {
      effect: "advance";
      player: EffectPlayer;
      by?: Amount | undefined;
      toZone?: Zone | undefined;
      filter?: Selector | undefined;
      as?: string | undefined;
    }
  | {
      effect: "retreat";
      player: EffectPlayer;
      by?: Amount | undefined;
      toZone?: Zone | undefined;
      filter?: Selector | undefined;
      as?: string | undefined;
    }
  | {
      /**
       * ESD03-008: a player picks cards and they're bound under `as`, nothing more; a later effect
       * uses the binding ("each player chooses 1 battle card …").
       */
      effect: "chooseCards";
      target: Selector;
      count: Count;
      chooser: "you" | "opponent";
      as: string;
    }
  | {
      effect: "mill";
      player: EffectPlayer;
      /** ESD05-001: the number of the zone this card occupies (`zoneOf`). */
      count: Amount;
      as?: string | undefined;
    }
  | {
      effect: "revealTop";
      player: "you";
      count: Amount;
      take:
        | { filter: Selector; count: Count }
        | { filter: Selector; count: Count }[];
      keep?: boolean | undefined;
      /** ESD03-004: the rest back into the deck, then shuffled. */
      rest: "discard" | "shuffleIntoDeck";
      as?: string | undefined;
    }
  | {
      effect: "boost";
      duration: "endOfTurn";
      target: Selector;
      stat: "counterPower" | "threat" | "rank";
      amount: Amount | "double";
      as?: string | undefined;
    }
  | {
      effect: "lookTop";
      player: "you";
      count: number;
      putBack: "anyNumberAnyOrder";
      rest: "discard";
      as?: string | undefined;
    }
  | {
      effect: "placeUnder";
      target: Selector;
      under: Selector;
      count?: Count | undefined;
      hostAs?: string | undefined;
      as?: string | undefined;
    }
  | {
      effect: "returnDiscardToDeck";
      player: EffectPlayer;
      as?: string | undefined;
    }
  | {
      effect: "swap";
      owner: "you" | "opponent";
      optional?: boolean | undefined;
      as?: string | undefined;
    }
  | {
      effect: "moveAsCountered";
      player: "you" | "opponent";
      as?: string | undefined;
    }
  | {
      effect: "activate";
      from: "deck" | "hand" | "discard";
      filter: Selector;
      count: Count;
      as?: string | undefined;
    }
  | {
      effect: "if";
      condition: Condition;
      then: Effect[];
      else?: Effect[] | undefined;
      as?: string | undefined;
    }
  | {
      effect: "returnToHand";
      from: "discard";
      target: Selector;
      as?: string | undefined;
    }
  | {
      effect: "createToken";
      name: string;
      zones?: ZoneSet | undefined;
      count?: number | "each" | undefined;
      emptyOnly?: true | undefined;
      as?: string | undefined;
    }
  | {
      effect: "chooseOne";
      options: ChoiceOptionData[];
      as?: string | undefined;
    }
  | {
      effect: "until";
      duration: "endOfTurn";
      abilities: DelayedAbility[];
      as?: string | undefined;
    }
  | {
      effect: "playMonster";
      from: "monsterDeck";
      filter: Selector;
      rankAbove: number;
      sharesTrait: boolean;
      increasesRage: boolean;
      as?: string | undefined;
    }
  | {
      effect: "moveMonsterVertically";
      player: "you" | "opponent";
      filter: Selector;
      fromZones: Zone[];
      as?: string | undefined;
    }
  | {
      effect: "loseGame" | "winGame";
      player: "you" | "opponent";
      as?: string | undefined;
    }
  | {
      effect: "setStrategyZones";
      player: "you";
      count: 3;
      as?: string | undefined;
    }
  | {
      effect: "grant";
      duration: "endOfTurn" | "nextEndPhase";
      modifier: Modifier;
      as?: string | undefined;
    }
  | { effect: "sendToDiscard"; target: Selector; as?: string | undefined }
  | {
      effect: "retrigger";
      keyword: "enter";
      target: Selector;
      as?: string | undefined;
    }
  | { effect: "custom"; handler: string; as?: string | undefined };

/** One option of a `chooseOne` effect (E7, 10.5.2.2.1); it is offered only while it can apply. */
export interface ChoiceOptionData {
  gates?: Gate[] | undefined;
  condition?: Condition | undefined;
  effects: Effect[];
}

/** A triggered ability an `until` effect creates for a while (a timed trigger, 10.6.5). */
export interface DelayedAbility {
  kind: "triggered";
  id: string;
  gates?: Gate[] | undefined;
  trigger: Trigger;
  condition?: Condition | undefined;
  optional?: boolean | undefined;
  effects: Effect[];
}

export const EffectSchema: z.ZodType<Effect> = z.lazy(() =>
  z.discriminatedUnion("effect", [
    z.strictObject({
      effect: z.literal("destroy"),
      target: DestroyTargetSchema,
      oneByOne: z.boolean().optional(),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("discard"),
      player: EffectPlayerSchema,
      /** E11: "hand" discards the whole hand. */
      count: z.union([CountSchema, z.literal("hand")]),
      filter: SelectorSchema.optional(),
      chooser: ChooserSchema,
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("discardDownTo"),
      player: EffectPlayerSchema,
      size: z.number().int().nonnegative(),
      /** E11: "may discard": that player is asked first. */
      optional: z.boolean().optional(),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("rage"),
      player: EffectPlayerSchema,
      delta: AmountSchema,
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("setRage"),
      player: EffectPlayerSchema,
      /**
       * A number, or `{ half: "up" }`: half that player's current rage, rounded up ("becomes half
       * its current value, rounded up", EBP05-062).
       */
      value: z.union([
        z.number().int().nonnegative(),
        z.strictObject({ half: z.literal("up") }),
      ]),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("search"),
      player: EffectPlayerSchema,
      filter: SelectorSchema,
      count: CountSchema,
      reveal: z.boolean().optional(),
      effects: z.array(EffectSchema),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("play"),
      from: SelectorSchema.shape.area,
      filter: SelectorSchema,
      count: CountSchema,
      zones: ZoneSetSchema.optional(),
      /** E18: stacked on top of the card this picks, in its zone (3.2.5, EBP03-043, EBP03-047). */
      onTop: SelectorSchema.optional(),
      asManyAsPossible: z.boolean().optional(),
      preferEmpty: z.boolean().optional(),
      /** Defaults to true: 8.2.1 limits only the main phase action. */
      ignoreRankLimit: z.boolean().optional(),
      /** At most one card per zone: stop when no unused zone is left (EBP02-028). */
      onePerZone: z.boolean().optional(),
      /**
       * Only the cards of the highest printed rank among those the filter picks; the player picks
       * among ties (ESD05-005, Paul's ruling).
       */
      order: z.literal("highestRank").optional(),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("addToHand"),
      target: SelectorSchema,
      /** Every card the target picks by default; "up to 1" asks which (E5). */
      count: CountSchema.optional(),
      ...asField,
    }),
    /** E12 (5.15.1): counter that player's monster, as 7.4.3 does (Q24). */
    z.strictObject({
      effect: z.literal("counter"),
      player: ChooserSchema,
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("shuffle"),
      player: EffectPlayerSchema,
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("draw"),
      player: EffectPlayerSchema,
      count: AmountSchema,
      ...asField,
    }),
    /**
     * #693: every card in the player's hand goes into their deck, which is then shuffled (5.3).
     * The cards stay hidden: only how many is logged (EBP05-054).
     */
    /**
     * #693 (EBP05-058): the target battle cards' whole stacks go under this strategy card, in
     * order (3.2.2, 3.2.4), as new cards (4.1.4); a battle token disappears (9.1.4.2).
     */
    z.strictObject({
      effect: z.literal("placeStacksUnder"),
      target: SelectorSchema,
    }),
    /**
     * #693 (EBP05-058): each stack that was under this strategy card when it left is played, as
     * it is, in a zone of its owner's choosing (5.11.1); the top card's [enter] triggers, and an
     * occupied zone overloads (11.5.1).
     */
    z.strictObject({ effect: z.literal("playStacksFromUnder") }),
    z.strictObject({
      effect: z.literal("returnHandToDeck"),
      player: EffectPlayerSchema,
      ...asField,
    }),
    /** #693: "draws cards until they have N cards in their hand" (5.4.2, EBP05-054). */
    z.strictObject({
      effect: z.literal("drawUpTo"),
      player: EffectPlayerSchema,
      size: z.number().int().positive(),
      ...asField,
    }),
    /**
     * #693: reveal the card of this rank in your monster deck to both players (5.10) and bind it
     * with `as` (EBP05-053: "Reveal the rank IV card in your monster deck. If it has ...").
     */
    z.strictObject({
      effect: z.literal("revealMonsterDeck"),
      rank: z.number().int().min(1).max(4),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("moveBattle"),
      target: SelectorSchema,
      to: ZoneSetSchema,
      optional: z.boolean().optional(),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("putOnDeck"),
      target: SelectorSchema,
      where: z.enum(["top", "bottom"]),
      /** The effect's player picks this many (E5, "up to 1"); without it, every card matches. */
      count: CountSchema.optional(),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("evolve"),
      target: SelectorSchema,
      /** "Evolve all of your ...": each card in turn (E18). */
      count: z.literal("all").optional(),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("chooseZone"),
      owner: ChooserSchema,
      /** Only these zones of the owner's field are offered (C3, EBP03-009). */
      zones: ZoneSetSchema.optional(),
      as: z.string().min(1),
    }),
    z.strictObject({
      effect: z.literal("advance"),
      player: EffectPlayerSchema,
      by: AmountSchema.optional(),
      toZone: ZoneSchema.optional(),
      /** The monster moves only if it matches (E1: "with 50,000 or lower threat level"). */
      filter: SelectorSchema.optional(),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("retreat"),
      player: EffectPlayerSchema,
      by: AmountSchema.optional(),
      toZone: ZoneSchema.optional(),
      /** The monster moves only if it matches (E1: "with 50,000 or lower threat level"). */
      filter: SelectorSchema.optional(),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("chooseCards"),
      target: SelectorSchema,
      count: CountSchema,
      chooser: ChooserSchema,
      as: z.string().min(1),
    }),
    z.strictObject({
      effect: z.literal("mill"),
      player: EffectPlayerSchema,
      count: AmountSchema,
      ...asField,
    }),
    /** E3: reveal the top N; take the matching cards into the hand, the rest to the discard pile. */
    z.strictObject({
      effect: z.literal("revealTop"),
      player: z.literal("you"),
      count: AmountSchema,
      /** Several picks are made in order, each from the cards left (EBP03-011). */
      take: z.union([
        z.strictObject({ filter: SelectorSchema, count: CountSchema }),
        z
          .array(z.strictObject({ filter: SelectorSchema, count: CountSchema }))
          .min(1),
      ]),
      /**
       * The taken cards stay on the deck, revealed and bound with `as`, for the next effect
       * (EBP04-079 plays them); otherwise they go to the hand.
       */
      keep: z.boolean().optional(),
      /**
       * Where the cards not taken go: the discard pile, or back into the deck, which is then
       * shuffled (ESD03-004, 5.10, 5.3; Dec 4, 2026).
       */
      rest: z.enum(["discard", "shuffleIntoDeck"]),
      ...asField,
    }),
    /**
     * E19: a bonus for the rest of the turn, fixed when it resolves (10.8.2) for the cards the
     * target picks then. `double` adds each card's current value.
     */
    z.strictObject({
      effect: z.literal("boost"),
      duration: z.literal("endOfTurn"),
      target: SelectorSchema,
      stat: z.enum(["counterPower", "threat", "rank"]),
      amount: z.union([AmountSchema, z.literal("double")]),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("lookTop"),
      player: z.literal("you"),
      count: z.number().int().positive(),
      putBack: z.literal("anyNumberAnyOrder"),
      rest: z.literal("discard"),
      ...asField,
    }),
    /** E4: cards from a hand, deck or discard pile go under a card on the field (3.2). Default: exactly 1. */
    z.strictObject({
      effect: z.literal("placeUnder"),
      target: SelectorSchema,
      under: SelectorSchema,
      count: CountSchema.optional(),
      /** Binds the card the cards went under; with several, the effect's player picks it. */
      hostAs: z.string().min(1).optional(),
      ...asField,
    }),
    /** E5: the whole discard pile into the deck, then the deck is shuffled. */
    z.strictObject({
      effect: z.literal("returnDiscardToDeck"),
      player: EffectPlayerSchema,
      ...asField,
    }),
    /** E9: choose 2 battle cards in that player's zones and swap them (5.6). */
    z.strictObject({
      effect: z.literal("swap"),
      owner: ChooserSchema,
      optional: z.boolean().optional(),
      ...asField,
    }),
    /** E13: move a monster as though it were countered (5.15.1.1 only; not a counter, Q14). */
    z.strictObject({
      effect: z.literal("moveAsCountered"),
      player: ChooserSchema,
      ...asField,
    }),
    /** E17: put a strategy card into an empty strategy zone and activate it, regardless of rank. */
    z.strictObject({
      effect: z.literal("activate"),
      from: z.enum(["deck", "hand", "discard"]),
      filter: SelectorSchema,
      count: CountSchema,
      ...asField,
    }),
    /** C1 ("if" part): effects that run only if a condition holds; `else` otherwise. */
    z.strictObject({
      effect: z.literal("if"),
      condition: ConditionSchema,
      then: z.array(EffectSchema),
      else: z.array(EffectSchema).optional(),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("returnToHand"),
      from: z.literal("discard"),
      target: SelectorSchema,
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("createToken"),
      /** The token's name (9.1.2.2), matched without case. */
      name: z.string().min(1),
      /** Your zones it may appear in; default any of yours (never the monster's zone, Q5). */
      zones: ZoneSetSchema.optional(),
      /** How many (default 1); `each` puts one in every zone of the set (EBP02-020). */
      count: z
        .union([z.number().int().positive(), z.literal("each")])
        .optional(),
      /**
       * Paul (Dec 11, 2026): only into a zone with no card. A named zone holding a card isn't
       * legal, and the placement is skipped, so the token never destroys a card (11.5). Without
       * it, a token may go into an occupied zone (#249).
       */
      emptyOnly: z.literal(true).optional(),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("chooseOne"),
      options: z
        .array(
          z.strictObject({
            gates: z.array(GateSchema).optional(),
            condition: ConditionSchema.optional(),
            effects: z.array(EffectSchema).min(1),
          }),
        )
        .min(2),
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("until"),
      duration: z.literal("endOfTurn"),
      abilities: z
        .array(
          z.strictObject({
            kind: z.literal("triggered"),
            id: z.string().min(1),
            gates: z.array(GateSchema).optional(),
            trigger: TriggerSchema,
            condition: ConditionSchema.optional(),
            optional: z.boolean().optional(),
            effects: z.array(EffectSchema).min(1),
          }),
        )
        .min(1),
      ...asField,
    }),
    /**
     * E18, Q27: a monster card from the monster deck, `rankAbove` ranks above the invading
     * monster and sharing a trait with it if `sharesTrait`, is stacked on it as the new invading
     * monster, keeping its zone; [enter] fires; it isn't the 8.5 action.
     */
    z.strictObject({
      effect: z.literal("playMonster"),
      from: z.literal("monsterDeck"),
      filter: SelectorSchema,
      rankAbove: z.number().int().positive(),
      sharesTrait: z.boolean(),
      increasesRage: z.boolean(),
      ...asField,
    }),
    /**
     * E14 (4.4.5.1, Q21): the monster moves straight across, 3 to 8, 4 to 7 or 5 to 6, from one
     * of `fromZones`. Neither an advance nor a retreat; 11.3 applies where it lands.
     */
    z.strictObject({
      effect: z.literal("moveMonsterVertically"),
      player: ChooserSchema,
      filter: SelectorSchema,
      fromZones: z.array(ZoneSchema).min(1),
      ...asField,
    }),
    /** E16 (1.2.1, 1.2.4): that player loses (or wins) the game. */
    z.strictObject({
      effect: z.enum(["loseGame", "winGame"]),
      player: ChooserSchema,
      ...asField,
    }),
    /** E20 (4.5.2): for the rest of the game the player has 3 strategy zones (EBP03-013). */
    z.strictObject({
      effect: z.literal("setStrategyZones"),
      player: z.literal("you"),
      count: z.literal(3),
      ...asField,
    }),
    /**
     * E19: a modifier that lasts for the rest of the turn (EBP04-014's counter-proof). Its target
     * is fixed at resolution; it ends at 7.5.6.
     */
    z.strictObject({
      effect: z.literal("grant"),
      /**
       * `endOfTurn` ends at 7.5.6. `nextEndPhase` ends after the end phase advance step (7.5.2)
       * of the picked cards' master's next end phase, one that starts after the grant.
       */
      duration: z.enum(["endOfTurn", "nextEndPhase"]),
      modifier: z.lazy(() => ModifierSchema),
      ...asField,
    }),
    /** Cards a search found (bound) go from the deck to the discard pile (EBP04-061). */
    z.strictObject({
      effect: z.literal("sendToDiscard"),
      target: SelectorSchema,
      ...asField,
    }),
    /**
     * T9 (F13, Q30): the [enter] abilities of the card the target picks go into standby again,
     * with no event; gates and conditions are checked as usual (EBP04-041).
     */
    z.strictObject({
      effect: z.literal("retrigger"),
      keyword: z.literal("enter"),
      target: SelectorSchema,
      ...asField,
    }),
    z.strictObject({
      effect: z.literal("custom"),
      handler: z.string().min(1),
      ...asField,
    }),
  ]),
);

export const ModifierSchema = z.union([
  z.strictObject({
    stat: z.enum(["counterPower", "threat", "rank"]),
    target: SelectorSchema,
    amount: AmountSchema,
  }),
  z.strictObject({
    stat: z.literal("totalCounterPower"),
    amount: AmountSchema,
  }),
  /** M2: cards in a hand count as `amount` ranks lower when played (8.2.1, 8.3.1). */
  z.strictObject({
    stat: z.literal("playRankReduction"),
    target: SelectorSchema,
    amount: AmountSchema,
  }),
  /** M1: the target monster cannot advance (5.13.1) or invade (8.6). */
  z.strictObject({ flag: z.literal("cannotAdvance"), target: SelectorSchema }),
  z.strictObject({ flag: z.literal("cannotInvade"), target: SelectorSchema }),
  /** The target monster doesn't make its end phase advance (7.5.2); other advances happen. */
  z.strictObject({
    flag: z.literal("cannotEndPhaseAdvance"),
    target: SelectorSchema,
  }),
  /**
   * The end phase advance (7.5.2) of its master's own invading monster (with one of `traits`,
   * when given) into the target battle card's zone doesn't happen: the monster retreats 1 zone
   * instead (5.13.2), and when it did, its master plays a `token` in the zone it left (5.11.4).
   */
  z.strictObject({
    flag: z.literal("repelsEndPhaseAdvance"),
    target: SelectorSchema,
    traits: z.array(z.string().min(1)).min(1).optional(),
    token: z.string().min(1).optional(),
  }),
  /**
   * While its master's own invading monster (with one of `traits`) is in the target battle card's
   * zone, `repelsEndPhaseAdvance` can't make it retreat: its 7.5.2 advance happens as usual.
   */
  z.strictObject({
    flag: z.literal("shieldsFromRepel"),
    target: SelectorSchema,
    traits: z.array(z.string().min(1)).min(1).optional(),
  }),
  /**
   * An exception to crush and destroy (11.3): its master's own invading monster (with one of
   * `traits`, when given) can occupy the target battle card's zone without destroying it.
   */
  z.strictObject({
    flag: z.literal("hostsMonster"),
    target: SelectorSchema,
    traits: z.array(z.string().min(1)).min(1).optional(),
  }),
  /** M1: `player` cannot play cards `what` picks (8.2, 8.3, Q32), or only not into `zones`. */
  z.strictObject({
    flag: z.literal("cannotPlay"),
    player: PlayerRefSchema,
    what: SelectorSchema,
    zones: ZoneSetSchema.optional(),
  }),
  /** M1, Q16: the target monster's master's rage can't be reduced by the opponent's effects. */
  z.strictObject({
    flag: z.literal("rageCannotBeReducedByOpponent"),
    target: SelectorSchema,
  }),
  /** M1: the target's counter power is not added in the counter phase (5.16.1). */
  z.strictObject({ flag: z.literal("cannotEngage"), target: SelectorSchema }),
  /**
   * M1: the target cannot be destroyed by the opponent's effects (5.12). #693: with `bySourceType`,
   * only by the effects of the opponent's cards of that type ("monster card's effects", EBP05-040).
   */
  z.strictObject({
    flag: z.literal("cannotBeDestroyedByOpponent"),
    target: SelectorSchema,
    bySourceType: z.enum(["Monster", "Battle", "Strategy"]).optional(),
  }),
  /**
   * #693: `player`'s discard pile can't be returned to their deck by their opponent's effects
   * (of cards of `bySourceType`): such an effect only shuffles (EBP05-020).
   */
  z.strictObject({
    flag: z.literal("discardStays"),
    player: PlayerRefSchema,
    bySourceType: z.enum(["Monster", "Battle", "Strategy"]).optional(),
  }),
  /**
   * E13: a monster that cannot be countered by `atOrBelow` or lower counter power (7.4.3); with
   * `insteadMoves` it moves as though countered (5.15.1.1).
   */
  z.strictObject({
    flag: z.literal("counterProof"),
    target: SelectorSchema,
    /** Without it, no counter power counters it ("cannot be countered", EBP04-031). */
    atOrBelow: z.number().int().positive().optional(),
    insteadMoves: z.boolean(),
  }),
  /** M1: `player` can't discard cards `what` picks to pay for an invasion (8.6.1, EBP04-029). */
  z.strictObject({
    flag: z.literal("cannotPayInvasionWith"),
    player: PlayerRefSchema,
    what: SelectorSchema,
  }),
  /** M1: `player` can't draw cards (5.4) during `phase` (EBP04-030). */
  z.strictObject({
    flag: z.literal("cannotDraw"),
    player: PlayerRefSchema,
    phase: PhaseSchema,
  }),
  /**
   * #693: the target monster's [rage] cannot be reduced below `value` (EBP05-005): an effect that
   * would lower it further leaves it at `value` (1.3.3).
   */
  z.strictObject({
    flag: z.literal("rageFloor"),
    target: SelectorSchema,
    value: z.number().int().positive(),
  }),
  /**
   * #693: hand cards `what` picks may be played on top of the target battle card (3.2.5),
   * ignoring their rank, from the main phase play (8.2): the host grants the play (EBP05-031).
   */
  z.strictObject({
    flag: z.literal("hostsOnTopPlay"),
    target: SelectorSchema,
    what: SelectorSchema,
  }),
  /**
   * #693: the target battle card doesn't move: effects that move or swap battle cards leave it
   * where it is; it can still be destroyed (EBP05-044).
   */
  z.strictObject({ flag: z.literal("cannotMove"), target: SelectorSchema }),
  /**
   * #693: the target cards lose their abilities while this is in force (EBP05-060: "[opponent-turn]
   * Your [godzilla] monster cards lose their abilities"), keywords included.
   */
  z.strictObject({ flag: z.literal("losesAbilities"), target: SelectorSchema }),
  /** M1: the target monster can't be moved by its opponent's effects; a counter still moves it. */
  z.strictObject({
    flag: z.literal("cannotBeMovedByOpponent"),
    target: SelectorSchema,
  }),
  /**
   * #693: the target monster doesn't advance by its opponent's effects (EBP05-012); it can still
   * retreat or be moved behind, and its own invasions and end phase advance are unchanged.
   */
  z.strictObject({
    flag: z.literal("cannotBeAdvancedByOpponent"),
    target: SelectorSchema,
  }),
  /** M1: the target strategy card isn't sent to the discard pile at 7.2.3 (EBP04-089, like Base). */
  z.strictObject({
    flag: z.literal("staysInStrategyZone"),
    target: SelectorSchema,
  }),
]);
export type Modifier = z.infer<typeof ModifierSchema>;

export const CostSchema = z.strictObject({
  optional: z.boolean(),
  effects: z.array(EffectSchema).min(1),
});
export type Cost = z.infer<typeof CostSchema>;

export const ReplaceableEventSchema = z.strictObject({
  /**
   * `destroyed` (10.9, Q1); `strategyToDiscard`: a strategy card would go from its strategy zone
   * to the discard pile at 7.2.3 (E21, EBP02-012); `invasionCost`: the card discarded for an
   * invasion (8.6.1), here by `what`'s monster (EBP03-004: the top card of the deck instead).
   */
  event: z.enum([
    "destroyed",
    "strategyToDiscard",
    "invasionCost",
    /** The 7.2.4 reset of `what`'s master's rage to 0 (EBP04-010, Q16). */
    "rageReset",
  ]),
  what: SelectorSchema,
});
export type ReplaceableEvent = z.infer<typeof ReplaceableEventSchema>;

/** Keyword abilities written as data; the engine expands them (12.5, 12.6, 12.7, 12.8, 12.9). */
export const KeywordAbilitySchema = z.discriminatedUnion("name", [
  z.strictObject({
    name: z.literal("burst"),
    rank: z.number().int().min(1).max(4),
  }),
  z.strictObject({
    name: z.literal("evolution"),
    rank: z.number().int().positive(),
    trait: z.string().min(1),
  }),
  z.strictObject({
    name: z.literal("base"),
    effects: z.array(EffectSchema).optional(),
  }),
  z.strictObject({
    name: z.literal("revenge"),
    effects: z.array(EffectSchema).min(1),
    /** T2: "you may", "if ...", and "A: B" costs, as on a triggered ability. */
    optional: z.boolean().optional(),
    condition: ConditionSchema.optional(),
    cost: CostSchema.optional(),
  }),
  /**
   * [bully]: this battle card has `repelsEndPhaseAdvance` (its master's monster with one of
   * `traits` is repelled from its zone at 7.5.2, leaving `token` in the zone it left).
   */
  z.strictObject({
    name: z.literal("bully"),
    traits: z.array(z.string().min(1)).min(1).optional(),
    token: z.string().min(1).optional(),
  }),
  /** [buddy]: this battle card has `hostsMonster` (its master's monster with one of `traits`). */
  z.strictObject({
    name: z.literal("buddy"),
    traits: z.array(z.string().min(1)).min(1).optional(),
  }),
  /**
   * [overlord] (official glossary, Dec 17, 2026): "no further monster cards can be played as your
   * invading monster" while this card is it. The printed icon counts for cards without data.
   */
  z.strictObject({ name: z.literal("overlord") }),
  z.strictObject({
    name: z.literal("resonance"),
    colors: z.array(z.enum(["Red", "Blue", "Green", "White"])).min(2),
  }),
]);
export type KeywordAbility = z.infer<typeof KeywordAbilitySchema>;

export const AbilitySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("triggered"),
    id: z.string().min(1),
    gates: z.array(GateSchema).optional(),
    trigger: TriggerSchema,
    /** Areas besides the field where the ability is active (10.3.4): "when this card is discarded". */
    activeIn: z
      .array(z.enum(["hand", "discard"]))
      .min(1)
      .optional(),
    condition: ConditionSchema.optional(),
    optional: z.boolean().optional(),
    cost: CostSchema.optional(),
    /**
     * #693: "This ability activates only once per turn" (EBP05-013): it doesn't trigger again
     * once it has resolved this turn, or while it waits in standby.
     */
    oncePerTurn: z.literal(true).optional(),
    effects: z.array(EffectSchema).min(1),
  }),
  z.strictObject({
    kind: z.literal("continuous"),
    id: z.string().min(1),
    gates: z.array(GateSchema).optional(),
    condition: ConditionSchema.optional(),
    modifiers: z.array(ModifierSchema).min(1),
  }),
  z.strictObject({
    kind: z.literal("replacement"),
    id: z.string().min(1),
    gates: z.array(GateSchema).optional(),
    replaces: ReplaceableEventSchema,
    condition: ConditionSchema.optional(),
    optional: z.boolean().optional(),
    instead: z.array(EffectSchema).min(1),
  }),
  z.strictObject({ kind: z.literal("keyword"), keyword: KeywordAbilitySchema }),
  /**
   * M2: how the card is played from the hand (8.2.1, 8.3.1): its rank counts as reduced by
   * `rankReduction` while the gates are open and the condition holds, or the play is forbidden
   * while `forbidden` holds. After the play it has its printed rank.
   */
  /** K3: the rank I monster starts the game in `startZone` instead of zone 1 (6.3.1.6, Q31). */
  z.strictObject({
    kind: z.literal("setup"),
    id: z.string().min(1),
    startZone: ZoneSchema,
  }),
  z.strictObject({
    kind: z.literal("playRule"),
    id: z.string().min(1),
    gates: z.array(GateSchema).optional(),
    condition: ConditionSchema.optional(),
    rankReduction: AmountSchema.optional(),
    forbidden: ConditionSchema.optional(),
    /**
     * M2: the reduction applies only to a main phase play on top of a card this picks, which
     * stacks the card on it (3.2.5, EBP03-051).
     */
    onTopOf: SelectorSchema.optional(),
    /**
     * M2: the reduction is paid for with this optional cost, chosen with the play (EBP04-045:
     * "you may discard 1 non-blue battle card ... to play this card with its rank reduced by 2").
     * Only a discard of exactly 1 hand card is built.
     */
    cost: CostSchema.optional(),
    /** M2: a battle card that can only be played in these zones, by any means (EBP04-067). */
    onlyInZones: z.array(ZoneSchema).min(1).optional(),
    /**
     * M2 (Q22, Q23): a monster card that may also be played (8.5) on top of the invading monster
     * this picks, ignoring 8.5.1's rank and trait match; still the turn's monster play, rage +1.
     */
    monsterOnto: SelectorSchema.optional(),
    /** With `monsterOnto`: a card from the monster deck goes under that monster first (EBP04-012). */
    placeUnderFrom: SelectorSchema.optional(),
    /**
     * #617 (R-78, Paul, Dec 10, 2026; Q23 as ruled): a monster deck card that may become the
     * invading monster after a counter (5.15.1.2) on top of the monster this picks, which meets
     * the trait requirement; the rank requirement is unchanged. No play from the hand
     * (EBP04-033/034 Kaizer Ghidorah: only after a Monster X rank II is countered).
     */
    counterOnto: SelectorSchema.optional(),
  }),
  /**
   * C5, Q34: when its owner's cards in `area` are counted as `type` cards, by either player, this
   * card counts as one too (EBP03-071). It is not that type for anything else.
   */
  z.strictObject({
    kind: z.literal("countsAs"),
    id: z.string().min(1),
    type: z.literal("Monster"),
    area: z.literal("discard"),
  }),
]);
export type Ability = z.infer<typeof AbilitySchema>;

/** A deck condition: every card of a type meets traits/rank, or the deck holds enough of a type. */
const DeckConditionSchema = z.union([
  z.strictObject({
    every: z.enum(["Monster", "Battle", "Strategy"]),
    anyTraits: z.array(z.string().min(1)).min(1).optional(),
    minRank: z.number().int().positive().optional(),
    text: z.string().min(1),
  }),
  z.strictObject({
    atLeast: z.number().int().positive(),
    cards: z.enum(["Monster", "Battle", "Strategy"]),
    text: z.string().min(1),
  }),
]);

/** Deck construction rules on a card (Q13, Resonance 12.8). */
export const DeckRuleSchema = z.discriminatedUnion("rule", [
  z.strictObject({ rule: z.literal("anyNumber") }),
  /**
   * K2 (6.1.2, 12.8.2): on a rank I monster, cards of `colors` may be in the deck, and every
   * condition must hold: every card of `cards` type has one of `anyTraits` and at least `minRank`,
   * or the deck holds at least `atLeast` cards of `cards` type.
   */
  z.strictObject({
    rule: z.literal("resonance"),
    colors: z.array(z.enum(["Red", "Blue", "Green", "White"])).min(2),
    conditions: z.array(DeckConditionSchema).min(1),
  }),
  /**
   * A deck restriction on a rank I monster without Resonance's colors (6.1.2): every condition
   * must hold, as Resonance's do, and the deck keeps the rank I monster's own colors (6.1.1.3).
   */
  z.strictObject({
    rule: z.literal("restriction"),
    conditions: z.array(DeckConditionSchema).min(1),
  }),
]);
export type DeckRule = z.infer<typeof DeckRuleSchema>;

export const AbilityStatusSchema = z.enum(["implemented", "partial", "manual"]);
export type AbilityStatus = z.infer<typeof AbilityStatusSchema>;

export const CardAbilitiesSchema = z
  .strictObject({
    deckCardNumber: z.string().min(1),
    status: AbilityStatusSchema,
    abilities: z.array(AbilitySchema),
    deckRules: z.array(DeckRuleSchema).optional(),
    notes: z.string().min(1).optional(),
  })
  .superRefine((card, ctx) => {
    const ids = card.abilities.flatMap((a) => ("id" in a ? [a.id] : []));
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({
        code: "custom",
        message: `${card.deckCardNumber}: duplicate ability id`,
      });
  });
export type CardAbilities = z.infer<typeof CardAbilitiesSchema>;

/** One set's file: `deckCardNumber` -> abilities. */
export const AbilityFileSchema = z
  .record(z.string().min(1), CardAbilitiesSchema)
  .superRefine((file, ctx) => {
    for (const [key, card] of Object.entries(file))
      if (key !== card.deckCardNumber)
        ctx.addIssue({
          code: "custom",
          message: `key ${key} holds ${card.deckCardNumber}`,
        });
  });
export type AbilityFile = z.infer<typeof AbilityFileSchema>;

/** The set files, by set code. Each new set file is added here. */
export const ABILITY_FILES: Record<string, unknown> = {
  EBP01: ebp01,
  EBP02: ebp02,
  EBP03: ebp03,
  EBP04: ebp04,
  ESC01: esc01,
  ESD01: esd01,
  ESD02: esd02,
  ESD03: esd03,
  ESD04: esd04,
  FC01: fc01,
  PR: pr,
  ESD05: esd05,
  EBP05: ebp05,
};

let loaded: Map<string, CardAbilities> | null = null;

/** Every set file, validated once on first use. Throws on invalid data. */
export function loadAbilities(): Map<string, CardAbilities> {
  if (loaded) return loaded;
  const map = new Map<string, CardAbilities>();
  for (const [set, raw] of Object.entries(ABILITY_FILES)) {
    const result = AbilityFileSchema.safeParse(raw);
    if (!result.success)
      throw new Error(
        `abilities/${set}.json is invalid: ${result.error.message}`,
      );
    for (const [number, card] of Object.entries(result.data))
      map.set(number, card);
  }
  loaded = map;
  return map;
}

/**
 * Adds a set's ability file at runtime (the cards from `registerCards`), validated like the
 * bundled files. Entries for card numbers already known are skipped. Returns how many were added.
 */
export function registerAbilities(raw: unknown): number {
  const result = AbilityFileSchema.safeParse(raw);
  if (!result.success)
    throw new Error(
      `registered abilities are invalid: ${result.error.message}`,
    );
  const map = loadAbilities();
  let added = 0;
  for (const [number, card] of Object.entries(result.data))
    if (!map.has(number)) {
      map.set(number, card);
      added++;
    }
  return added;
}

/** A card's abilities by `deckCardNumber`. A card with no entry is `manual` with no abilities. */
export function getCardAbilities(deckCardNumber: string): CardAbilities {
  const map = loadAbilities();
  const found = map.get(deckCardNumber);
  if (found) return found;
  // A card with no ability entry: one empty entry per number (the search asks for it often).
  let empty = manualEntries.get(deckCardNumber);
  if (!empty) {
    empty = { deckCardNumber, status: "manual", abilities: [] };
    manualEntries.set(deckCardNumber, empty);
  }
  return empty;
}

/** The empty entries `getCardAbilities` hands out for cards with no ability entry, by number. */
const manualEntries = new Map<string, CardAbilities>();
