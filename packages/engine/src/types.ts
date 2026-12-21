import type { Card, Modifier } from "@gojisim/cards";
import type { LoopInfo } from "./loop";

export type PlayerId = string;

/** A zone number, 1 to 8 (4.4.3). */
export type ZoneNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const ZONE_NUMBERS: readonly ZoneNumber[] = [1, 2, 3, 4, 5, 6, 7, 8];

/** A physical card in the game. */
export interface CardInstance {
  /**
   * Object identity. A card gets a fresh id each time it moves to another area, except for a
   * move from zone to zone (4.1.4).
   */
  instanceId: string;
  /** `Card.id` in `cards.json` (or a test fixture), looked up in `GameState.cards`. */
  cardId: number;
  owner: PlayerId;
  /**
   * Statuses on this object, e.g. "cannotEngage" (5.16). A move to another area makes a new
   * object without them (4.1.4). Omitted when empty.
   */
  statuses?: CardStatus[];
  /** How the card was played, for "played through ..." conditions (format.md change 7). */
  playedVia?: "evolution" | "burst" | "effect" | "hand";
}

/** A status an effect can put on a card. */
export type CardStatus = "cannotEngage";

/**
 * Cards stacked on each other, bottom first. A stack counts as one card and only the top card's
 * information is read unless an effect says otherwise (3.2).
 */
export type CardStack = CardInstance[];

/** A strategy card in a strategy zone, with the turn it was placed (7.2.3). */
export interface StrategyPlacement {
  card: CardInstance;
  placedOnTurn: number;
  /** #693 (EBP05-058): whole battle card stacks under this card, oldest first (3.2.4). */
  under?: CardStack[];
}

/**
 * #693 (EBP05-058): the stacks that were under a strategy card when it left. The cards are in their
 * owner's discard pile (3.2.4: they moved with it; Monarch, Dec 18), and this names them, by
 * instance id, oldest stack and bottom card first, until its ability plays them.
 */
export interface WaitingStacks {
  /** The instance id the strategy card had in its strategy zone. */
  source: string;
  stacks: string[][];
}

export interface PlayerState {
  id: PlayerId;
  /** Zones 1 to 8 (4.4). Each normally holds at most one battle card stack (11.5). */
  zones: Record<ZoneNumber, CardStack[]>;
  /** The 2 strategy zones (4.5). Each normally holds at most one strategy card (11.5). */
  /** 2 strategy zones (4.5.2), or 3 once an effect gives a third for the rest of the game (E20). */
  strategyZones: [
    StrategyPlacement[],
    StrategyPlacement[],
    ...StrategyPlacement[][],
  ];
  /** #693 (EBP05-058): stacks waiting for a strategy card's "when this card leaves" ability. */
  waitingStacks?: WaitingStacks[];
  /** Monster cards not yet played (4.6). Hidden from the opponent. */
  monsterDeck: CardInstance[];
  /** The invading monster stack (4.7); the top card is the active monster (3.2.3.1). */
  invadingMonsterZone: CardStack;
  /** Zone the invading monster occupies (3.3.3); `null` before setup places it. */
  monsterPosition: ZoneNumber | null;
  /** Main deck, top card first (4.8). Hidden from both players. */
  deck: CardInstance[];
  /** Hidden from the opponent (4.9). */
  hand: CardInstance[];
  discard: CardInstance[];
  /** Integer, never below 0 (3.4). */
  rage: number;
}

export type Phase = "start" | "main" | "counter" | "end";

/**
 * Engine steps, named by rule number, in the order a turn runs them (spec "Turn structure").
 * `7.3.2` is the turn player's play timing, where the engine waits for an action.
 */
export const STEPS = [
  "7.2.1",
  "7.2.2",
  "7.2.3",
  "7.2.4",
  "7.2.5",
  "7.3.1",
  "7.3.2",
  "7.4.1",
  "7.4.2",
  "7.4.3",
  "7.4.4",
  "7.5.1",
  "7.5.2",
  "7.5.3",
  "7.5.4",
  "7.5.5",
  "7.5.6",
  "7.5.7",
] as const;

export type Step = (typeof STEPS)[number];

/**
 * An automatic ability in standby (10.6.2), as plain JSON. Its behavior lives in the ability
 * registry under `abilityId` (see `registerAbility`).
 */
export interface StandbyAbility {
  /** Unique per standby entry; a trigger that fires twice makes two entries (10.6.2.1). */
  standbyId: string;
  abilityId: string;
  /** The card whose ability triggered (it may have left its area since, 10.6.7). */
  sourceInstanceId: string;
  sourceCardId: number;
  /** The player who plays and resolves it (10.6.7.1: fixed when it entered standby). */
  master: PlayerId;
  timestamp: number;
  /** The log entry (event) that triggered it. */
  event: LogEntry;
}

/**
 * A timed trigger (10.6.5), created by an effect or keyword rather than printed on an active card.
 * `burstDiscard` fires once (10.6.5.1): at the beginning of the master's next end phase, send the
 * card from the invading monster to the discard pile, even if it isn't on top (12.5.2.1).
 * `delayed` is an ability an `until` effect created ("when your monster card invades this turn,
 * ..."): its trigger is checked like a card's, whether or not the card is still active, until the
 * period ends at 7.5.6.
 */
export type TimedTrigger =
  | {
      kind: "burstDiscard";
      sourceInstanceId: string;
      sourceCardId: number;
      master: PlayerId;
    }
  | {
      kind: "delayed";
      /** `<deckCardNumber>#<id>` of the created ability. */
      abilityId: string;
      sourceInstanceId: string;
      sourceCardId: number;
      master: PlayerId;
      until: "endOfTurn";
    };

/** Why a manual override window opens: a card without ability data whose text would apply. */
export interface ManualCause {
  instanceId: string;
  cardId: number;
  /** The card's master, who closes the window. */
  master: PlayerId;
  /** `played`, `strategy`, `phase <name>` or `invading`. */
  reason: string;
}

/** Where a manual move sends a card; always an area of the card's owner. */
export type ManualDestination =
  | {
      area:
        | "hand"
        | "deckTop"
        | "deckBottom"
        | "discard"
        | "monster"
        | "monsterDeck";
    }
  | { area: "zone"; zone: ZoneNumber }
  | { area: "strategy"; strategyZone: StrategyZoneNumber };

/** One manual override operation (spec "Manual override"): logged, and public to both players. */
export type ManualOp =
  | { kind: "move"; instanceId: string; to: ManualDestination }
  | { kind: "rage"; player: PlayerId; delta: number }
  | { kind: "advance"; player: PlayerId }
  | { kind: "retreat"; player: PlayerId }
  | { kind: "draw"; player: PlayerId; count: number }
  | { kind: "shuffle"; player: PlayerId }
  | { kind: "reveal"; instanceId: string };

/** A continuous effect in force, ordered by timestamp (10.8.1.7). Filled in from M3d. */
export interface ContinuousEffect {
  effectId: string;
  timestamp: number;
  duration:
    | "untilEndOfTurn"
    | "untilEndPhaseAdvance"
    | "whileSourceActive"
    | "permanent";
  /** With `untilEndPhaseAdvance`: whose next end phase advance step (7.5.2) ends it. */
  endPhaseOf?: PlayerId;
  /**
   * E19 (`boost`): fixed bonuses for the cards picked when the effect resolved (10.8.2). A card
   * that moves to another area is a new object (4.1.4), so its bonus ends.
   */
  bonuses?: {
    instanceId: string;
    stat: "counterPower" | "threat" | "rank";
    amount: number;
  }[];
  /** E19 (`grant`): a flag modifier for the rest of the turn on the cards picked at resolution. */
  flags?: { instanceId: string; modifier: Modifier }[];
  /**
   * Q11: rage placed under a card, kept as a count on it (EBP04-089). A card that moves to
   * another area is a new object (4.1.4), so the count stays behind and no longer applies.
   */
  counter?: { instanceId: string; count: number };
  /**
   * Cards linked by an ability (EBP04-067 and its token): when either is no longer in the zone it
   * was linked in, the link ends and `abilityId` of the source card goes into standby.
   */
  link?: {
    master: PlayerId;
    abilityId: string;
    sourceInstanceId: string;
    sourceCardId: number;
    cards: { instanceId: string; player: PlayerId; zone: ZoneNumber }[];
  };
}

export type ResultReason =
  /** Victory through invasion (5.13.1.1.2). */
  | "invasion"
  /** The countered player had no next monster (5.15.1.2.1, 5.15.1.2.2). */
  | "victoryThroughCountering"
  | "concession"
  /** A card effect made a player win or lose (1.2.4). */
  | "effect"
  /** Both players lost at the same time (1.2.2), or an unstoppable loop (13.1). */
  | "draw";

/** A loss recorded during one process, resolved together with any others (1.2.1, 1.2.2). */
export interface PendingLoss {
  player: PlayerId;
  reason: ResultReason;
  rule: string;
}

export type ChoiceKind =
  /** Which of the player's standby abilities to play next (10.4.3.2, 10.6.3.1). */
  | "standbyOrder"
  /** The next invading monster after a counter (5.15.1.2). */
  | "nextMonster"
  /** A target card for an ability's effect (10.5.3), one card per choice. */
  | "target"
  /** A zone for a `chooseZone` effect or an effect play (format.md, 5.11.1). */
  | "zone"
  /** Yes or no: use an optional ability, or pay an optional cost (10.5.4, Q2). */
  | "confirm"
  /** Which replacement effect applies first, when 2 or more would (10.9.2.1). */
  | "replacementOrder"
  /** One of a "choose one of the following" effect's options (10.5.2.2.1, E7). */
  | "option"
  /**
   * A manual override window (spec "Manual override", format.md change 10): a manual card's
   * ability would trigger. Both players may take `manual` actions; its player chooses `done`.
   */
  | "manual";

export interface ChoiceOption {
  /**
   * Standby id for `standbyOrder`, card instance id for `nextMonster` and `target`,
   * `<player>:<zone>` for `zone`, `yes` or `no` for `confirm`, and `done` to stop choosing "up to
   * N" targets or to find nothing in a search (5.8.1.2).
   */
  id: string;
  /** The card behind the option; `null` for a zone or `done`. */
  cardId: number | null;
  /** For `standbyOrder`: the ability that would resolve. */
  abilityId: string | null;
}

/** A card or zone an effect bound with `as`, for later effects of the same resolution. */
export type Binding =
  | { kind: "zone"; player: PlayerId; zone: ZoneNumber }
  /** #693: a number a trigger bound ("draws N cards", EBP05-046). */
  | { kind: "count"; n: number }
  | {
      kind: "cards";
      /** Last known information of each card (10.10). */
      cards: {
        instanceId: string;
        cardId: number;
        rank: number | null;
        counterPower: number | null;
        threat: number | null;
      }[];
    };

/** A data ability part-way through resolving, kept while it waits for a choice (format.md). */
export interface Resolution {
  standby: StandbyAbility;
  /**
   * `useAbility`: asking whether to use an optional ability; `payCost`: asking whether to pay an
   * optional cost (Q2); `cost`: performing the cost; `main`: performing the effects.
   */
  stage: "useAbility" | "payCost" | "cost" | "main";
  /** Position of the current effect: an index per nesting level (a search's own effects). */
  path: number[];
  bindings: Record<string, Binding>;
  /** Progress inside the current effect: cards chosen so far (or `done`). */
  chosen: string[];
  /** Progress inside the current effect: zones chosen so far, `<player>:<zone>`. */
  zonePicks: string[];
  /** The answer to the current `confirm` choice. */
  answer: "yes" | "no" | null;
  /** Replacement abilities picked, in order, for destroyed cards with 2 or more (10.9.2.1). */
  replacementPicks: string[];
  /** The card an effect works on once picked (the battle card being evolved, 5.17). */
  subject: string | null;
  /** The branch each `if` (0 then, 1 else) or `chooseOne` (option) took, keyed by path. */
  branches?: Record<string, number>;
  /**
   * Cards an effect still has to work through one at a time ("evolve all", E18), or the cards a
   * `revealTop` revealed.
   */
  queue?: string[];
  /** The cards each finished pick of a `revealTop` with several takes took (E3, EBP03-011). */
  takes?: string[][];
}

/** A choice the engine is waiting for. Only `player` may act, with `choose` (or `concede`). */
export interface PendingChoice {
  /** Matches `choose.choiceId`, so a stale choice is rejected. */
  id: number;
  player: PlayerId;
  kind: ChoiceKind;
  rule: string;
  options: ChoiceOption[];
  /** The options are hidden cards only `player` may see (a hand, a searched deck). */
  private?: true;
  /**
   * #250: a zone choice for tokens played at once: the zones already picked (`<player>:<zone>`)
   * and the token going there, so the board can show them until every token is placed.
   */
  picked?: { zone: string; cardId: number }[];
  /**
   * #357: for a zone choice, the card being placed (its card id), so the board can hold it in a
   * tray and play it like a hand card. Derived state: records carry only the picks.
   */
  placing?: number;
}

export interface GameResult {
  /** `null` for a draw. */
  winner: PlayerId | null;
  reason: ResultReason;
  rule: string;
}

export interface LogEntry {
  seq: number;
  type: string;
  /** The player the entry is about; `null` for game-level entries. */
  player: PlayerId | null;
  /** Public information only, so the log can go to every viewer unfiltered. */
  payload: Record<string, unknown>;
}

/** The whole game as plain, serializable JSON (no classes, no Maps). */
export interface GameState {
  version: 1;
  /** Normalized 32-bit seed. Never sent to clients. */
  seed: number;
  /** Current mulberry32 state. Never sent to clients. */
  rngState: number;
  nextInstanceId: number;
  nextTimestamp: number;
  players: [PlayerState, PlayerState];
  /** Shared by both players (4.11). */
  resolutionArea: CardInstance[];
  firstPlayer: PlayerId;
  turn: number;
  turnPlayer: PlayerId;
  phase: Phase;
  /** The next engine step to run. */
  step: Step;
  /**
   * The step in progress, for display (M5d): the step that ran last (its check timing may still
   * be open, waiting for a choice), or 7.3.2 once a main-phase action is taken. `step` names the
   * next one, so a choice from a counter (5.15) shows 7.4.3 or 7.4.4 here, not 7.5.1.
   */
  currentStep: Step;
  turnFlags: {
    /** Invasion is once per turn (8.6.2). */
    invasionUsed: boolean;
    /** Playing a monster card is once per turn (Paul's ruling). */
    monsterPlayed: boolean;
  };
  standby: StandbyAbility[];
  continuousEffects: ContinuousEffect[];
  /** Counter power totalled at 7.4.2, compared at 7.4.3; `null` outside the counter phase. */
  counterTotal: number | null;
  /** A choice the engine is waiting for; the engine does nothing else until it is made. */
  pendingChoice: PendingChoice | null;
  /** A data ability waiting for a choice in the middle of its resolution; otherwise `null`. */
  resolution: Resolution | null;
  /** Instance ids of cards revealed to both players until they move or the effect ends (5.10). */
  revealed: string[];
  /**
   * Optional replacements asked during an engine step (E21, 7.2.3): the card, the replacement
   * and the answer (`null` while the choice is open). Cleared when the step finishes.
   */
  replacementAsks?: {
    instanceId: string;
    abilityId: string;
    /** `done`: the replacement has been applied; the step runs on without the replaced part. */
    answer: "yes" | "no" | "done" | null;
  }[];
  /** Timed triggers waiting for a later point in the game (10.6.5), e.g. Burst's discard. */
  timedTriggers: TimedTrigger[];
  /** Manual cards whose ability would trigger, each waiting for a manual override window. */
  manualQueue: ManualCause[];
  /** The check timing in progress while a choice inside it is pending (10.4.3). */
  checkTiming: { rule: string } | null;
  /** Losses recorded during the current process (1.2.2); empty between processes. */
  pendingLosses: PendingLoss[];
  nextChoiceId: number;
  /** Canonical state hashes since the last player choice this turn, for loop detection (13.1). */
  loopGuard: string[];
  /** Set when an infinite loop ended the game in a draw (13.1.1.3). */
  loop: LoopInfo | null;
  result: GameResult | null;
  /** Every card that takes part in this game, keyed by `Card.id`. */
  cards: Record<string, Card>;
  log: LogEntry[];
  /**
   * Players whose target picks are always asked (M5d: human seats in `/play`). For them 10.5.3.1's
   * automatic pick (N or fewer legal targets for "exactly N") becomes a choice to confirm, one
   * option per remaining target. Omitted when empty, as for bots, stress and `/debug`.
   */
  confirmSingleTarget?: PlayerId[];
  /**
   * Players who confirm every choice the engine would otherwise make alone (M5e, Paul's ruling:
   * every decision a human makes shows a modal). It covers `confirmSingleTarget`'s target picks
   * plus a single next monster (5.15.1.2), a single legal zone for an effect play (5.11.1) and a
   * single destination for a move (5.2.1). Omitted when empty.
   */
  confirmSingleOption?: PlayerId[];
  /**
   * Players who choose which card evolves next when one effect evolves several ("evolve all",
   * 5.17; Paul, Dec 20). Without it they evolve in zone order, as before, so older records and
   * online games already under way replay unchanged. Bots never have it. Omitted when empty.
   */
  chooseEvolveOrder?: PlayerId[];
}

/**
 * The First / Second pick (M5e): two face-down cards, one First and one Second, shuffled by the
 * seeded RNG at 6.3.1.4. `player` picks `card` (0 or 1); whoever ends up with First goes first.
 */
export interface FirstPick {
  player: PlayerId;
  card: 0 | 1;
}

/** One of a player's two strategy zones (4.5.2). */
export type StrategyZoneNumber = 1 | 2 | 3;

/** A turn player's choice at the main phase play timing (spec "Actions", 8). */
export type Action =
  /** Play a battle card from hand to one of the player's zones (8.2, 10.5.2.1.2). */
  | {
      type: "playBattle";
      player: PlayerId;
      cardInstanceId: string;
      zone: ZoneNumber;
      /**
       * M2: played on top of the card in that zone, stacked on it (3.2.5), with the play rule's
       * reduced rank (EBP03-051).
       */
      onTop?: true;
      /**
       * M2: the hand card discarded to play this card with its rank reduced (EBP04-045), the
       * play rule's optional cost.
       */
      costCardInstanceId?: string;
    }
  /** Activate a strategy card from hand into an empty strategy zone (8.3). */
  | {
      type: "activateStrategy";
      player: PlayerId;
      cardInstanceId: string;
      strategyZone: StrategyZoneNumber;
    }
  /** Discard a monster card from hand for +1 rage (8.4). */
  | { type: "gainRage"; player: PlayerId; cardInstanceId: string }
  /** Stack a monster card from hand on the invading monster (8.5). */
  | {
      type: "playMonster";
      player: PlayerId;
      cardInstanceId: string;
      /**
       * M2 (Q22): the monster deck card that goes under the invading monster first, for a play by
       * the card's own rule (EBP04-012).
       */
      underInstanceId?: string;
    }
  /** Discard a card from hand and advance once per invasion icon point (8.6). */
  | { type: "invade"; player: PlayerId; cardInstanceId: string }
  /**
   * Invade paying with the top card of the deck instead of a hand card (8.6, E21 `invasionCost`,
   * EBP03-004): offered while the invading monster has that replacement.
   */
  | { type: "invadeFromDeck"; player: PlayerId }
  /** End the play timing and the main phase (10.4.4.3). */
  | { type: "pass"; player: PlayerId }
  /**
   * A manual override operation, legal for either player while a `manual` window is open. Not
   * listed by `getLegalActions` (its parameters are free); `applyAction` validates it.
   */
  | { type: "manual"; player: PlayerId; op: ManualOp }
  /** Answer the pending choice (`state.pendingChoice`). */
  | { type: "choose"; player: PlayerId; choiceId: number; optionId: string }
  /** Concede: legal for either player at any time while the game runs (1.2.3). */
  | { type: "concede"; player: PlayerId };

export type ActionType = Action["type"];
