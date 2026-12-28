# GojiSim Ability Format (M4b)

Approved by Paul, Oct 21, 2026. Inputs: `docs/abilities/survey.md`, `docs/abilities/findings.md`, `docs/rules/spec.md`.

## Summary

Card abilities are written as JSON data, one file per set, validated by a Zod schema, and run by one interpreter in `@gojisim/engine`. Each ability is one of 3 kinds:

- **triggered:** an event puts it in standby (10.6), and it resolves at a check timing.
- **continuous:** it changes values or flags while active (10.8).
- **replacement:** it swaps one event for another (10.9).

Abilities are built from 6 parts: gates, triggers, conditions, selectors, effects and modifiers. These cover all 31 starter cards and the M4a survey's top patterns across all 384 cards.

Cards the format can't express yet use one of two fallbacks:

- a `custom` effect that names a code handler.
- `status: "manual"`. The card's text then shows in the viewer, and players resolve it with manual override actions.

## Rulings Q1 to Q14 (Paul approved all proposed answers, Oct 21, 2026)

| #   | Ruling                                                                                                                          | Format impact                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Q1  | "When destroyed, ... instead" also replaces crush and destroy (11.3) and the overload rule (11.5)                               | Replacement effects hook every destroy, including rule actions                                   |
| Q2  | The `A: B` cost is optional. With no card to pay, nothing happens                                                               | `cost` with `optional: true`                                                                     |
| Q3  | "Play 2 ...": play as many as possible, empty zones first; occupied zones allowed                                               | `play` effect with `asManyAsPossible`, `preferEmpty`                                             |
| Q4  | When invading triggers once per zone advanced                                                                                   | `invading` event fires per advance step                                                          |
| Q5  | "Move to an unoccupied zone" never means the own monster's zone. Burst plays count as monster plays                             | Zone set `unoccupied` excludes the monster's zone                                                |
| Q6  | City of Tokyo in zone 8: its "other battle card in zone 8" bonus has no target. Its two bonuses stack                           | Selector `other: true` excludes the source                                                       |
| Q7  | Awakening is checked when the trigger fires and again on resolution                                                             | Gates are checked at both points                                                                 |
| Q8  | Evolve searches the deck by the target's Evolution rank and trait, then shuffles. An evolved card counts as played              | `evolve` effect reuses the Evolution keyword's search; records `playedVia: "evolution"`          |
| Q9  | [Your Turn] / [Opponent's Turn] make an ability active only during that turn. `opponent-turn` and `opponents-turn` are the same | `turn` gate                                                                                      |
| Q10 | Strategy text that is its own trigger stays active in the strategy zone and does nothing on placement                           | Strategy abilities declare their own trigger; `placedInStrategyZone` only when the text has none |
| Q11 | Rage placed under a card is a counter on that card                                                                              | Card counters in state                                                                           |
| Q12 | Scraped typos are fixed through an override file                                                                                | `text-overrides.json`                                                                            |
| Q13 | "Any number of this card" lifts the 4-copy limit                                                                                | `deckRules` on the card                                                                          |
| Q14 | "Moves as though countered" only moves; it is not a counter                                                                     | `moveAsCountered` effect fires no countered event                                                |

## How abilities run

Loop (from M3d, extended in M4): action or effect about to happen -> replacement check (10.9, new) -> event happens (logged) -> match triggers, gates checked (new) -> standby (10.6.2, once per match) -> check timing (10.4.3 order) -> resolve effects, gates rechecked, choices (new) -> effects create new events -> back to the start.

- Replacement effects run before an event, so the original event never happens (10.9.1.1). A replacement ability fires no trigger of its own.
- Gates (turn, Awakening, active area) are checked when a trigger matches and again when it resolves (Q7).
- Continuous abilities never enter standby. `getThreat`, `getCounterPower` and `getRank` read through the 10.8.1 layers (printed, abilities, flags, rage, numbers) each time they're called.

## Ability schema

Each set has one file, `packages/cards/data/abilities/<SET>.json`, keyed by `deckCardNumber`. The Zod schema lives in `packages/cards/src/abilities.ts`; the types below are the contract. A card without an entry has `status: "manual"` by default.

```typescript
type CardAbilities = {
  deckCardNumber: string;
  status: "implemented" | "partial" | "manual"; // partial: some abilities manual
  abilities: Ability[];
  deckRules?: DeckRule[]; // Q13, Resonance (12.8)
  notes?: string; // rulings used, with Q numbers
};

type Ability =
  | {
      kind: "triggered";
      id: string;
      gates?: Gate[];
      trigger: Trigger;
      condition?: Condition;
      optional?: boolean;
      cost?: Cost;
      effects: Effect[];
    }
  | {
      kind: "continuous";
      id: string;
      gates?: Gate[];
      condition?: Condition;
      modifiers: Modifier[];
    }
  | {
      kind: "replacement";
      id: string;
      gates?: Gate[];
      replaces: ReplaceableEvent;
      condition?: Condition;
      optional?: boolean;
      instead: Effect[];
    }
  | { kind: "keyword"; keyword: KeywordAbility }; // Burst, Evolution, Base, Revenge

type Gate =
  | { gate: "turn"; whose: "yours" | "opponents" } // Q9
  | { gate: "awakening"; zone: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 }; // 12.4

type Trigger =
  | { on: "enter" } // 12.2
  | { on: "invading" } // 12.3, per advance (Q4)
  | { on: "placedInStrategyZone" } // 10.1.1.1.2 (Q10)
  | { on: "phaseBegins"; phase: Phase; whose: "yours" | "opponents" | "either" }
  | { on: "destroyed"; what: Selector }
  | { on: "discarded"; what: Selector; byOpponentEffect?: boolean }
  | {
      on: "rageChanged";
      whose: PlayerRef;
      change: "increased" | "reduced" | "setToZero";
    }
  | { on: "cardPlayed"; by: PlayerRef; what: Selector }
  | { on: "countered"; whose: PlayerRef }
  | { on: "advanced"; whose: PlayerRef; toZone?: Zone }
  | { on: "gameStarts" };

type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { rage: PlayerRef; op: Op; value: number }
  | { zoneOf: "this" | "yourMonster" | "opponentMonster"; in: ZoneSet }
  | { count: Selector; op: Op; value: number }
  | { monsterRank: PlayerRef; op: Op; value: number }
  | { playedVia: "evolution" | "burst" | "effect" }
  | { didLastStep: true }; // "if you do" (10.5.4)

type Selector = {
  owner: "you" | "opponent" | "any";
  area:
    | "zones"
    | "hand"
    | "deck"
    | "discard"
    | "strategy"
    | "monster"
    | "monsterDeck"
    | "under"
    | "bound"; // bound = a card named by `as`
  this?: true;
  other?: true; // other: excludes the source (Q6)
  type?: "Monster" | "Battle" | "Strategy";
  name?: string;
  traits?: string[];
  keyword?: string;
  colors?: string[];
  rank?: { op: Op; value: number | ValueRef };
  zones?: ZoneSet;
  bind?: string; // area: "bound" reads this name
};

type ZoneSet =
  | Zone[]
  | {
      relation: "adjacentTo" | "sameColumnAs" | "inFrontOf" | "behind";
      of: "this" | "yourMonster" | "opponentMonster" | { bound: string };
      includeSelf?: boolean;
    }
  | "unoccupied"
  | "any"; // unoccupied never includes your monster's zone (Q5)

type Amount = number | { per: Selector; times: number } | ValueRef;
type ValueRef = { ref: string; field: "rank" | "counterPower" | "threat" }; // last known info (10.10)

type Modifier =
  | {
      stat: "counterPower" | "threat" | "rank";
      target: Selector;
      amount: Amount;
    }
  | { stat: "totalCounterPower"; amount: Amount }
  | {
      flag:
        | "cannotEngage"
        | "cannotBeDestroyedByOpponent"
        | "cannotAdvanceOrInvade"
        | "cannotBeCounteredAtOrBelow"
        | "rageCannotBeReduced";
      target: Selector;
      value?: number;
    };

type Cost = { optional: boolean; effects: Effect[] }; // `A: B` (Q2), `you may A to B` (10.5.4)

type Count = { exact: number } | { upTo: number } | "all" | "anyNumber";
```

Each effect is an object with an `effect` key (see the table below). Each effect can carry `as: "<name>"`, which binds what it touched so later effects in the same ability can reference it (for example, "the discarded card's rank"). Bindings last for one resolution.

## Building blocks and coverage

The 22 effects below cover every starter card. With the 7 modifiers, they also cover the survey's 20 most common patterns. Rows marked M12 are defined in the schema now but built later.

**Effects**

| Effect                  | Parameters                                                                                                                                           | Survey cards | Starters | Built in |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------- | -------- |
| `destroy`               | `target: { select, count, chooser }`, `oneByOne?`                                                                                                    | 93           | 7        | M4c      |
| `discard`               | `player`, `count`, `filter`, `chooser`                                                                                                               | 36           | 1        | M4d      |
| `discardDownTo`         | `player`, `size` (that player chooses which to keep, 5.7.2)                                                                                          | 19           | 3        | M4d      |
| `rage`                  | `player`, `delta` (+ or -), floor 0 (3.4.4)                                                                                                          | 52           | 3        | M4c      |
| `setRage`               | `player`, `value`                                                                                                                                    | 3            | 0        | M12      |
| `search`                | `player`, `filter`, `count`, `reveal?`, then nested `effects` on the found cards; may find nothing (5.8.1.2)                                         | 14           | 2        | M4d      |
| `play`                  | `from`, `filter`, `count`, `zones?`, `asManyAsPossible?`, `preferEmpty?`, `ignoreRankLimit?` (default true: 8.2.1 limits only the main phase action) | 24           | 2        | M4d      |
| `addToHand`             | `target` (usually bound)                                                                                                                             | 14           | 1        | M4d      |
| `shuffle`               | `player`                                                                                                                                             | 16           | 2        | M4d      |
| `draw`                  | `player`, `count`                                                                                                                                    | 14           | 1        | M4c      |
| `moveBattle`            | `target`, `to: ZoneSet`, `optional?`                                                                                                                 | 9            | 1        | M4e      |
| `putOnDeck`             | `target`, `where: top or bottom`                                                                                                                     | 6            | 2        | M4e      |
| `evolve`                | `target` (search by its Evolution keyword, Q8)                                                                                                       | 9            | 1        | M4f      |
| `chooseZone`            | `owner`, `as` (binds the chosen zone)                                                                                                                | 10           | 1        | M4c      |
| `advance` / `retreat`   | `player`, `by` or `toZone`                                                                                                                           | 25           | 0        | M12      |
| `mill`                  | `player`, `count`                                                                                                                                    | 19           | 0        | M12      |
| `revealTop` / `lookTop` | `player`, `count`, then nested effects                                                                                                               | 17           | 0        | M12      |
| `placeUnder`            | `target`, `under`                                                                                                                                    | 14           | 0        | M12      |
| `returnToHand`          | `from: discard`, `target`                                                                                                                            | 17           | 0        | M12      |
| `createToken`           | `name`, `zones`                                                                                                                                      | 10           | 0        | M12      |
| `chooseOne`             | `options: Effect[][]` (10.5.2.2.1)                                                                                                                   | 9            | 0        | M12      |
| `custom`                | `handler: string`: named code for one card                                                                                                           | as needed    | 0        | any      |

**Modifiers (continuous)**

| Modifier                                                                                                                       | Survey cards | Starters |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------ | -------- |
| `counterPower` +/- N on selected cards                                                                                         | 71           | 5        |
| `threat` +/- N on a monster                                                                                                    | 23           | 2        |
| `rank` +/- N (8.2.1 and 8.3.1 legality read the modified rank)                                                                 | 21           | 0        |
| `totalCounterPower` + N                                                                                                        | 7            | 0        |
| Flags: cannot engage, cannot be destroyed, cannot advance or invade, cannot be countered at or below N, rage cannot be reduced | 25           | 0        |

**Gates, triggers and conditions used by the starters**

- Gates: `turn` (2 starters, 59 cards), `awakening` (4 starters, 44 cards).
- Triggers: `enter` (8 starters), `invading` (4), `placedInStrategyZone` (5), `phaseBegins` via Evolution (2), `rageChanged` (1), `cardPlayed` (1).
- Conditions: `rage` (5 starters), `zoneOf` (3), `monsterRank` (1), `playedVia` (1), `count` scaling via `Amount.per` (1).
- Replacement: `replaces: "destroyed"` (2 starters, 13 cards), on every destroy, including rule actions (Q1).
- Keywords as data: Burst (3 starters), Evolution (2 starters). Base, Revenge and Resonance are in the schema for M12.

## Worked examples

**ESD01-003 Godzilla (2023):** "If this card has 2 or more [rage], this card gains +5000 threat level."

```json
{
  "deckCardNumber": "ESD01-003",
  "status": "implemented",
  "abilities": [
    {
      "kind": "continuous",
      "id": "rage-threat",
      "condition": { "rage": "you", "op": ">=", "value": 2 },
      "modifiers": [
        {
          "stat": "threat",
          "target": { "owner": "you", "area": "monster", "this": true },
          "amount": 5000
        }
      ]
    }
  ]
}
```

**ESD01-010 City of Tokyo:** two bonuses on "your other battle card in zone 8". They stack, and give nothing when City of Tokyo is the zone 8 card (Q6).

```json
{
  "deckCardNumber": "ESD01-010",
  "status": "implemented",
  "abilities": [
    {
      "kind": "continuous",
      "id": "rage-bonus",
      "condition": { "rage": "you", "op": ">=", "value": 2 },
      "modifiers": [
        {
          "stat": "counterPower",
          "target": {
            "owner": "you",
            "area": "zones",
            "type": "Battle",
            "other": true,
            "zones": [8]
          },
          "amount": 5000
        }
      ]
    },
    {
      "kind": "continuous",
      "id": "awakening-bonus",
      "gates": [{ "gate": "awakening", "zone": 6 }],
      "modifiers": [
        {
          "stat": "counterPower",
          "target": {
            "owner": "you",
            "area": "zones",
            "type": "Battle",
            "other": true,
            "zones": [8]
          },
          "amount": 5000
        }
      ]
    }
  ]
}
```

**ESD01-011 Godzilla (2023):** an Enter trigger plus a replacement on destroy. The replacement also covers rule-action destruction (Q1).

```json
{
  "deckCardNumber": "ESD01-011",
  "status": "implemented",
  "abilities": [
    {
      "kind": "triggered",
      "id": "enter-rage",
      "trigger": { "on": "enter" },
      "condition": { "rage": "you", "op": ">=", "value": 2 },
      "effects": [{ "effect": "rage", "player": "opponent", "delta": -1 }]
    },
    {
      "kind": "replacement",
      "id": "bottom-instead",
      "replaces": {
        "event": "destroyed",
        "what": { "owner": "you", "area": "zones", "this": true }
      },
      "instead": [
        {
          "effect": "putOnDeck",
          "target": { "owner": "you", "area": "zones", "this": true },
          "where": "bottom"
        }
      ]
    }
  ]
}
```

**ESD01-013 Ginza Annihilated:** strategy text that is its own trigger, gated to your turn. It does nothing on placement (Q9, Q10).

```json
{
  "deckCardNumber": "ESD01-013",
  "status": "implemented",
  "abilities": [
    {
      "kind": "triggered",
      "id": "rage-destroy",
      "gates": [{ "gate": "turn", "whose": "yours" }],
      "trigger": { "on": "rageChanged", "whose": "you", "change": "increased" },
      "effects": [
        {
          "effect": "destroy",
          "target": {
            "select": {
              "owner": "opponent",
              "area": "zones",
              "type": "Battle",
              "rank": { "op": "<=", "value": 6 }
            },
            "count": { "exact": 1 },
            "chooser": "you"
          }
        }
      ]
    }
  ]
}
```

**ESD02-004 Godzilla (1994):** an optional cost, with a bound card whose rank feeds the destroy filter (Q2, Q4, 10.10).

```json
{
  "deckCardNumber": "ESD02-004",
  "status": "implemented",
  "abilities": [
    {
      "kind": "triggered",
      "id": "invading-destroy",
      "trigger": { "on": "invading" },
      "cost": {
        "optional": true,
        "effects": [
          {
            "effect": "discard",
            "player": "you",
            "count": { "exact": 1 },
            "filter": { "owner": "you", "area": "hand", "type": "Battle" },
            "chooser": "you",
            "as": "paid"
          }
        ]
      },
      "effects": [
        {
          "effect": "destroy",
          "target": {
            "select": {
              "owner": "opponent",
              "area": "zones",
              "type": "Battle",
              "rank": {
                "op": "<=",
                "value": { "ref": "paid", "field": "rank" }
              }
            },
            "count": "all",
            "chooser": "you"
          }
        }
      ]
    }
  ]
}
```

**ESD02-007 Mothra (Larva) (1992):** Evolution is a keyword, so the engine expands it into the 12.6.2 trigger. The data carries only the rank and trait.

```json
{
  "deckCardNumber": "ESD02-007",
  "status": "implemented",
  "abilities": [
    {
      "kind": "keyword",
      "keyword": { "name": "evolution", "rank": 5, "trait": "Mothra" }
    }
  ]
}
```

The engine expands that keyword into an optional `phaseBegins` (main, yours) trigger. It runs `search` for a Battle card with trait Mothra and rank 5 or lower, plays it on top of this card with `playedVia: "evolution"`, then shuffles. ESD02-010's `playedVia` condition reads that value.

## Engine changes for M4

Each one adds a line to `docs/rules/spec.md`.

| #   | Change                                                                                                                                                                                           | Why                   | Source                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- | ---------------------- |
| 1   | Ability loader: reads `abilities/<SET>.json`, validates it with Zod at startup, and replaces the M3d test-only registry                                                                          | Abilities become data | This doc               |
| 2   | Interpreter: matches triggers, evaluates conditions and selectors, runs effects, binds `as` names for the rest of one resolution                                                                 | Runs the data         | 10.5                   |
| 3   | Gates checked when a trigger matches and again at resolution                                                                                                                                     | Q7, Q9                | 10.3.2                 |
| 4   | A replacement check before each destroy, including crush and destroy (11.3) and the overload rule (11.5)                                                                                         | Q1                    | 10.9                   |
| 5   | Strategy cards: a `placedInStrategyZone` trigger only when the card's ability declares it; otherwise its abilities stay active in the strategy zone. Remove `strategyTextPending`                | Q10                   | 10.3.4.3               |
| 6   | `invading` event fires once per advance step of an invasion, and only if the monster moved (12.3.2.1)                                                                                            | Q4                    | 12.3                   |
| 7   | Card memory on each instance: `playedVia`, counters (Q11), `placedOnTurn`                                                                                                                        | Q8, Q11               | 12.5, 12.6             |
| 8   | `getCounterPower(card)` and `getRank(card)` through the 10.8.1 layers, next to the existing `getThreat`. 7.4.2, 8.2.1 and 8.3.1 call them                                                        | F10                   | 10.8.1                 |
| 9   | Revealed cards: `getPlayerView` shows a card to both players while it is revealed (5.10)                                                                                                         | F12                   | 5.10                   |
| 10  | Manual override action set in `/debug`: move a card, change rage, advance or retreat, draw, shuffle, reveal. Offered when a `manual` card's ability would trigger. Every manual action is logged | Hybrid mode           | Spec "Manual override" |

**Deferred to M12** (other sets): vertical monster moves, moving as though countered (Q14), the third strategy zone, starting in zone 5, extra advances, placing cards under cards, tokens, "trigger all [enter] abilities again" (F13), Japanese-name matching for FC01 and PR cards, and the Revenge keyword (12.7: triggers when the card goes from the field to the discard pile, other than by overload processing; inactive while stacked under another card). Revenge is built with the first set that uses it (EBP02, 11 cards); Paul approved Oct 21, 2026.

## M4 build plan

Five PRs cover all 31 starter cards. Each card gets one test per ability, named with its card number and the rule it exercises.

1. **M4c ability core:** loader, interpreter, gates, continuous modifiers, `getCounterPower`/`getRank` layers. Effects `destroy`, `rage`, `draw`, `chooseZone`. Cards: ESD01-001, 003, 008, 009, 010, 016; ESD02-001, 002, 006, 009, 011, 012, 013, 015 (14 cards).
2. **M4d hand and deck effects:** `discard`, `discardDownTo`, `search`, `play`, `addToHand`, `shuffle`, costs, per-step `invading`, revealed cards in views. Cards: ESD01-002, 004, 014, 015; ESD02-003, 004, 005, 010 (8 cards).
3. **M4e replacement, move and rage triggers:** the replacement check on every destroy, `moveBattle`, `putOnDeck`, `rageChanged` and `cardPlayed` triggers, strategy-zone activity (Q10). Cards: ESD01-011, 012, 013 (3 cards).
4. **M4f Burst and Evolution:** Burst play legality and its end-phase discard (12.5), the Evolution keyword, `evolve`, `playedVia`. Cards: ESD01-005, 006, 007; ESD02-007, 008, 014 (6 cards).
5. **M4g finish:** manual override actions in `/debug`, a coverage report (`pnpm abilities:coverage` lists every card as implemented, partial or manual), text-override typo fixes (Q12), `deckRules` for "any number" (Q13), and stress runs with both official starter decks.

**M4 exit criteria**

- All 31 starter cards are `implemented`, each with passing effect tests.
- 1,000 stress games per policy with ESD01 official vs ESD02 official: 0 failures.
- Paul plays ESD01 official vs ESD02 official in `/debug` and confirms the card effects.

## M12 additions

Pieces from `docs/abilities/m12-plan.md` (approved by Monarch, Oct 23, 2026), added here as each PR builds them. The schema in `packages/cards/src/abilities.ts` is the contract.

### M12a-1: C5, C6, C7, T1, T3, T4, T5, T6, T8

```typescript
type Selector = { ...;
  threat?: { op: Op; value: number };        // C5: the invading monster's threat includes rage (3.4.5)
  counterPower?: { op: Op; value: number };  // C5: through the 10.8.1 layers
  nameIncludes?: string;                     // C5: "with \"MB\" in their name"
  deckCardNumber?: string;                   // #854: this card number, any print (EBP02-046's "same name")
  anyTraits?: string[];                      // C5: "[gigan] or [megalon]"
  invadeIcon?: number;                       // C5: "a card with [invade-2]"
};

type Amount = ...
  | { rageOf: PlayerRef; times: number }             // C6: "for each of your opponent's [rage]"
  | { monsterRankOf: PlayerRef; times: number }      // C6
  | { unoccupiedZonesOf: PlayerRef; times: number }; // C6: not counting the monster's zone
type Count = { exact: number | Amount } | ...;       // C6: "destroy 1 for each ..."

type Condition = ... | { playedVia: "evolution" | "burst" | "effect" | "hand" };  // C7: burst counts as hand

type Trigger = ...
  | { on: "destroyed"; what: Selector;               // T1: last known information (10.6.4.1.2)
      cause?: "effect" | "crush" | "overload"; by?: PlayerRef;
      invasion?: true;                               // a crush by an invasion advance (EBP01-007)
      as?: string }                                  // binds the card, rank included
  | { on: "discarded"; what: Selector; from: "hand" | "strategy";        // T3
      cause?: "effect" | "cost" | "invasion" | "rage"; byOpponentEffect?: boolean; as?: string }
  | { on: "countered"; whose: "this" | PlayerRef }                         // T4
  | { on: "advanced"; whose: "this" | PlayerRef; toZone?: Zone;           // T5
      intoColumnOf?: "opponentMonster"; during?: Phase }
  | { on: "invades"; whose: PlayerRef; intoZones?: Zone[] };              // T6: once per invasion

// T3: a triggered ability may also be active in a hand or the discard pile (10.3.4).
type TriggeredAbility = { ...; activeIn?: ("hand" | "discard")[] };

// T8: abilities that last until the end of the turn, as timed triggers (10.6.5). Their triggers
// are checked whether or not the card is still active, and can fire more than once: "this turn"
// is the indicated period (10.6.5.1). They end at 7.5.6.
type Effect = ... | { effect: "until"; duration: "endOfTurn"; abilities: TriggeredAbility[] };
```

Built differently from the plan:

- C5 `countsAs` (Godzilla's Skeleton, EBP03-071) waits for EBP03, its only card.
- T1 adds `invasion: true` for EBP01-007's "[invading] When this card destroys your battle cards". A card's own "when this card is destroyed" is not needed by any card yet.
- T3 `from` is required; a destroyed strategy card counts as sent from a strategy zone (EBP03-039).
- A cost that reduces your own rage needs that much rage (10.5.4.1, EBP01-020).

### M12a-2: C2, E1 to E5, E7 to E10, E13, E17, E18, M1, M2 (and C1's `if`)

```typescript
type Selector = { ...; stackOf?: "this" };          // E4: with area "under", the cards under this card
type Amount = ... | { invasionAdvancesThisTurn: PlayerRef };                     // C2 (5.13.3)
type Condition = ... | { thisTurn: "invaded" | "opponentBattleDestroyed"; whose?: PlayerRef };  // C2

type Effect = ...
  | { effect: "if"; condition: Condition; then: Effect[]; else?: Effect[] }       // C1, decided once
  | { effect: "advance" | "retreat"; player: EffectPlayer; by?: number; toZone?: Zone;
      filter?: Selector }                                                         // E1: moves only if it matches
  | { effect: "mill"; player: EffectPlayer; count: number; as?: string }          // E2 (5.7.3)
  | { effect: "lookTop"; player: "you"; count: number;
      putBack: "anyNumberAnyOrder"; rest: "discard" }                             // E3 (5.5): first picked on top
  | { effect: "placeUnder"; target: Selector; under: Selector; count?: Count }    // E4 (3.2), default exactly 1
  | { effect: "returnDiscardToDeck"; player: EffectPlayer }                       // E5, then shuffle (5.3)
  | { effect: "chooseOne"; options: { gates?: Gate[]; condition?: Condition; effects: Effect[] }[] }  // E7
  | { effect: "setRage"; player: EffectPlayer; value: number }                    // E8 (3.4)
  | { effect: "swap"; owner: "you" | "opponent"; optional?: boolean }             // E9 (5.6)
  | { effect: "moveBattle"; ... }               // E10: with several targets the effect's player picks one first
  | { effect: "moveAsCountered"; player: "you" | "opponent" }                     // E13 (5.15.1.1, Q14)
  | { effect: "activate"; from: "deck" | "hand" | "discard"; filter: Selector; count: Count }  // E17 (5.9)
  | { effect: "evolve"; target: Selector; count?: "all" };                        // E18: each in turn

type Modifier = ...
  | { flag: "cannotEngage"; target: Selector }                                    // M1 (5.16.1)
  | { flag: "cannotBeDestroyedByOpponent"; target: Selector }                     // M1 (5.12)
  | { flag: "counterProof"; target: Selector; atOrBelow: number; insteadMoves: boolean };  // E13 (7.4.3)

// M2: how a card is played from the hand (8.2.1, 8.3.1); after the play it has its printed rank.
type Ability = ... | { kind: "playRule"; id: string; gates?: Gate[]; condition?: Condition;
                       rankReduction?: Amount; forbidden?: Condition };
```

Built differently from the plan:

- C1's `if` effect is built here (EBP01 needs it after a mill). `didLastStep` stays with EBP02.
- M1 builds the flags EBP01 uses: `cannotEngage`, `cannotBeDestroyedByOpponent` and E13's `counterProof`. The other M1 flags (cannot advance, invade, play, draw, be moved; rage that can't be reduced) come with their first cards.
- M2 builds `rankReduction` and `forbidden`. `onlyInZones` and `alternative` come with EBP04.
- E5's `returnToHand` is `addToHand` from the discard pile, as before; `putOnDeck` already takes cards from the discard pile.
- E3 `revealTop` is not needed: EBP01-015's "reveal the top 5 and send them to your discard pile" is a mill, since the discard pile is public.
- A card the opponent's effects can't destroy can still be chosen by them; the destroy does nothing to it (1.3.3; Q35, Paul's provisional ruling, `docs/rules/rulings-to-confirm.md`). Crush and destroy (11.3) and overload (11.5) still destroy it.
- `chooseOne` offers only the options whose gates are open and whose condition holds, as choice kind `option`. With one, it runs without a choice, except for seats that confirm every choice (`confirmSingleOption`: human seats in `/play`, Paul's ruling), which see the one-option modal.

### M12b-1: C3, T7, E3, E11, E19, K3, CU, and M1/M2 additions

```typescript
type ZoneSet = ... | { relation: "sameNumberAs" | "atOrBefore"; of: ZoneAnchor };  // C3 (4.4.3, 4.4.5.3)
type Selector = { ...; stackOf?: "this" | "yourMonster" };       // cards under your monster (EBP02-065)
type Condition = ... | { amount: Amount; op: Op; value: number };  // EBP02-079

type Trigger = ...
  | { on: "invading"; as?: string }                 // T7: binds the card discarded for this invasion
  | { on: "cardPlayed"; ...; from?: "hand" | "deck" | "discard" | "monsterDeck"; as?: string }  // T7
  | { on: "discarded"; ...; from: "hand" | "strategy" | "monster"; cause?: ... | "burst" };    // Burst's discard

type Effect = ...
  | { effect: "revealTop"; player: "you"; count: number;
      take: { filter: Selector; count: Count }; rest: "discard" }                   // E3 (5.10)
  | { effect: "discard"; ...; count: Count | "hand" }                                // E11: the whole hand
  | { effect: "discardDownTo"; ...; optional?: boolean; as?: string }               // E11: "may discard"; binds them
  | { effect: "play"; ...; onePerZone?: boolean }                                   // EBP02-028
  | { effect: "boost"; duration: "endOfTurn"; target: Selector;
      stat: "counterPower" | "threat" | "rank"; amount: Amount | "double" }        // E19 (10.8.2)
  | { effect: "custom"; handler: "jointStruggle" };                                 // CU (EBP02-080)

type Modifier = ...
  | { stat: "playRankReduction"; target: Selector; amount: Amount }                 // M2: other hand cards
  | { flag: "cannotAdvance" | "cannotInvade"; target: Selector }                     // M1
  | { flag: "cannotPlay"; player: PlayerRef; what: Selector; zones?: ZoneSet };     // M1, Q32

type Ability = ... | { kind: "setup"; id: string; startZone: Zone };              // K3 (6.3.1.6, Q31)
```

Built differently from the plan:

- E19 is a `boost` effect: bonuses fixed at resolution for the cards picked then, kept in `state.continuousEffects` and ended at 7.5.6. `gate: "phase"` and `snapshot` amounts wait for a card that needs them.
- C3 builds `sameNumberAs` and `atOrBefore`; zone-number conditions and `numbersFrom` come with EBP03 and EBP04.
- T7's binding also covers [invading] ("the card discarded for this card's invade action", EBP02-022): the latest invasion discard by the monster's master.
- `cannotPlay` reads `what` wherever the card is, so an effect that would put a strategy card into play from the discard pile is blocked too (Q32).
- `cannotAdvance` stops every advance, the 7.5.2 one included (1.3.3).
- CU handlers live in `packages/engine/src/customHandlers.ts` and register when the engine loads.
- A `rage` effect whose delta is an amount ("by 1 for each ...") makes one change of `times` per counted card, each its own event (Q38).
- A selector's `type: "Battle"` also picks tokens, which are battle cards in zones (Q39, 9.1.4.1).

### M12b-2: E6 tokens, T2 Revenge, E12, E15, E21

```typescript
type Effect = ...
  | { effect: "createToken"; name: string; zones?: ZoneSet; count?: number | "each" }  // E6 (9.1.2, 5.11.4)
  | { effect: "counter"; player: "you" | "opponent" }                                    // E12 (5.15.1, Q24)
  | { effect: "addToHand"; target: Selector; count?: Count }                            // E5: "up to 1"
  | { effect: "advance" | "retreat"; ...; by?: Amount };                                // E15: by an amount

type Trigger = ...
  | { on: "advanced"; ...; cause?: "endPhase" | "invasion" | "effect" }                 // E15
  | { on: "revenge" };                                       // T2: expanded from the keyword

// T2 (12.7): the keyword carries what a triggered ability would.
type KeywordAbility = ... | { name: "revenge"; effects: Effect[]; optional?: boolean;
                              condition?: Condition; cost?: Cost };

// E21: a strategy card leaving at 7.2.3 can be replaced; `optional` asks its master.
type ReplaceableEvent = { event: "destroyed" | "strategyToDiscard"; what: Selector };
```

Built differently from the plan:

- Token data is `packages/cards/data/tokens.json` (the base print of each Token in `cards.json`, kept in step by a test), so the engine doesn't load the full card list (decision 33). A token joins the game's card catalog the first time one appears.
- Tokens are battle cards (Q39). A token that would go to the discard pile or a deck disappears (9.1.4.2, logged `tokenGone`); it never counts toward the deck it came from.
- Revenge expands into a trigger checked from the discard pile: the destroy event names the destroyed top card's new id there. Overload (11.5) doesn't trigger it (Q17), and neither does a card that was under another (12.7.3).
- E15 is `advance` with `by` as an amount, from an `advanced` trigger with `cause: "endPhase"`; the extra advances are by an effect, so they don't trigger it again (EBP02-056). EBP04-007's "advances 2 zones" comes with EBP04.
- E12 `counter` is always the last effect: if the next-monster choice opens, the resolution ends there and the choice continues the check timing.
- E21 builds `strategyToDiscard` at 7.2.3 with optional replacements: the step asks the replacement's master per card and runs again with the answers (`state.replacementAsks`). The `rageReset` and `invasionCost` events come with EBP04 and EBP03.

### M12c-1: EBP03 with built pieces (and small extensions), EPR-020

No new pieces from the plan: C4, E14, E16, E20, K1, K2, X and C5's `countsAs` come with M12c-2. These extensions of built pieces carry the 66 EBP03 cards and EPR-020:

```typescript
type ZoneSet = ...
  | { relation: "horizontallyAdjacentTo"; of: Anchor }  // C3: beside it in its row (4.4.5.2, 4.4.5.5)
  | { ranksOf: string };                                // C3: zones numbered like the bound cards' ranks (EBP03-073)

type Effect = ...
  | { effect: "revealTop"; player: "you"; count: Amount;                   // E3: "as many as the opponent's monster's rank"
      take: { filter: Selector; count: Count } | { filter: Selector; count: Count }[]; rest: "discard" }
  | { effect: "chooseZone"; owner: "you" | "opponent"; zones?: ZoneSet; as: string }   // C3: only these zones
  | { effect: "play"; ...; onTop?: Selector }                               // E18: "play it on top of" that card (3.2.5)
  | { effect: "placeUnder"; ...; hostAs?: string }                          // E4: binds the card they went under
  | { effect: "putOnDeck"; ...; count?: Count }                             // E5: "up to 1"
  | { effect: "playMonster"; from: "monsterDeck"; filter: Selector;         // E18, Q27 (EBP03-074)
      rankAbove: number; sharesTrait: boolean; increasesRage: boolean }
  | { effect: "discardDownTo"; player: "each"; size: number };              // E11: each player (EBP03-029)

type Trigger = ...
  | { on: "destroyed"; ...; underAs?: string };  // binds the cards that were under it, now in the discard pile
```

Built differently from the plan:

- EBP03-004 (invade by milling the top card instead of discarding, an `invasionCost` replacement, and "this card's [rage] cannot be reduced by your opponent's effects") and EBP03-051 (a main phase play on top of a [little-godzilla] battle card at rank −2) are new actions, not data: they move to M12c-2 with the planned pieces. M12c-2 has 14 cards.
- "When this card is destroyed" abilities trigger from the card's last known information on the field (10.6.4.1.2): the engine checks the destroyed top card's own `destroyed` triggers with `what.this` after it leaves (EBP03-052). The destroy log lists the discard ids of the cards that were under it (`underDiscardIds`); the discard pile is public.
- `placeUnder` with several possible cards to go under asks the effect's player which one (it took the first before). A card on the field goes under alone; the cards under it stay in its zone.
- `play` with `onTop` stacks the played card on that card's stack (3.2.5), with no zone choice and no overload; with that card gone, nothing is played.
- A `discard` effect binds the discarded cards with `as` (EBP03-032: "+1,000 for each card discarded this way").
- "A card with [base] in play" is a strategy card with Base in your strategy zones; it reads the printed [base] icon until the Base cards get data in M12c-2 (decision 131).
- EPR-020's data is in a new `PR.json` set file; the rest of PR waits for M12e.

### M12c-2: C4, E14, E16, E20, K1, K2, X, C5 `countsAs`, and two new actions (EBP03 done)

```typescript
type Amount = ... | { colorsAmong: Selector; times: number };      // C4: distinct colors, White included

target { select; count; chooser; order?: "lowestRank" | "leftmost" | "rightmost" }   // X: ties to the chooser (Q33)

type Effect = ...
  | { effect: "moveMonsterVertically"; player: "you" | "opponent"; filter: Selector; fromZones: Zone[] }  // E14, Q21
  | { effect: "loseGame" | "winGame"; player: "you" | "opponent" }                                        // E16 (1.2.4)
  | { effect: "setStrategyZones"; player: "you"; count: 3 };                                              // E20 (4.5.2)

type Modifier = ... | { flag: "rageCannotBeReducedByOpponent"; target: Selector };   // M1, Q16
type ReplaceableEvent = { event: "destroyed" | "strategyToDiscard" | "invasionCost"; what: Selector };  // E21

playRule { ...; onTopOf?: Selector }                                  // M2: a main phase play on top of that card
{ kind: "countsAs"; id; type: "Monster"; area: "discard" }            // C5, Q34 (an ability kind)
{ kind: "keyword"; keyword: { name: "base" } }                        // K1: 7.2.3 skips the card
deckRules: [{ rule: "resonance"; colors: Color[]; conditions: (       // K2 (6.1.2, 12.8.2)
  { every: "Monster" | "Battle" | "Strategy"; anyTraits?: string[]; minRank?: number; text: string }
  | { atLeast: number; cards: "Monster" | "Battle" | "Strategy"; text: string })[] }]
```

Built differently from the plan:

- EBP03-004's `invasionCost` replacement is a new main phase action, `invadeFromDeck`, offered while the invading monster has it: the replacement's effects (a mill of 1, bound as `paid`) pay for the invasion, and the milled card's invasion icon counts (8.6.1.1). The `/play` prompt shows it as a button next to Pass.
- EBP03-051's play rule is a `playBattle` action with `onTop: true`, offered for zones whose top card the rule's `onTopOf` picks, at the reduced rank; the card is stacked on that card (3.2.5), with no overload. The plain play into that zone stays.
- C5's `countsAs` is an ability kind, not a selector filter: counting monster cards in its owner's discard pile (a condition's `count` or an amount's `per`) also counts the card, by either player (Q34); selecting monster cards never picks it.
- A strategy zone list holds 2 zones, or 3 after E20; strategy zone 3 shows on the mat in the corner past zone 8 only once a player has it.
- An "X" counter power or threat (printed as -1 in the card data) reads as 0; the card's ability gives it (EBP03-067).
- Base's automatic ability ("When any monster card invades into zones 6-8, [destroy] this card") is ordinary data: an `invades` trigger with `whose: "any"` and `intoZones: [6, 7, 8]` (Q18, Q19).
- EBP03-078's two destroys run in turn, the rightmost first; the leftmost is then picked among the cards left.

### M12d-1: EBP04 with built pieces (and small extensions)

No new pieces from the plan: T9 and M3, the two new monster plays (Q22, Q23), EBP04-045's play cost, EBP04-010's rage replacement and the three custom handlers come with M12d-2. These extensions of built pieces carry 77 EBP04 cards:

```typescript
type Selector = { ...; notColors?: Color[] };                        // C4: "non-red"
type Amount = ... | { per: Selector; times: number; every?: number }; // "for every 5" (rounded down)
type Condition = ... | { zoneNumber: "this"; op: Op; of: "opponentMonster" };  // C3 (EBP04-016)

target { ...; order?: ... | "lowestZone"; maxTotalRank?: number }   // X: one by one; "any number ... 7 or less"

type Trigger = ... | { on: "discarded"; ...; oncePerEffect?: true }  // EBP04-052

type Effect = ...
  | { effect: "revealTop"; ...; keep?: boolean }                     // E3: taken cards stay revealed for the next effect
  | { effect: "grant"; duration: "endOfTurn"; modifier: Modifier }   // E19: a flag for the turn (EBP04-014)
  | { effect: "sendToDiscard"; target: Selector };                   // a found card to the discard pile (EBP04-061)

type Modifier = ...
  | { flag: "counterProof"; target; atOrBelow?: number; insteadMoves: boolean }  // E13: no limit (EBP04-031)
  | { flag: "cannotPayInvasionWith"; player: PlayerRef; what: Selector }          // M1 (8.6.1, EBP04-029)
  | { flag: "cannotDraw"; player: PlayerRef; phase: Phase }                       // M1 (EBP04-030)
  | { flag: "cannotBeMovedByOpponent"; target: Selector };                        // M1 (EBP04-076)
```

Built differently from the plan:

- EBP04-014's "cannot be countered by 30,000 or lower counter power this turn" is a `grant` of E13's `counterProof`, fixed on the card at resolution and ended at 7.5.6 like a `boost` (Q20: it doesn't move).
- "You may play it in zone 8 instead" (EBP04-077) adds the card to the hand, revealed, then offers a play from the hand into zone 8.
- EBP04-055's "you may destroy 4 ... If you do not, destroy this card" is a `chooseOne`: the first option needs 4 other green battle cards, so with fewer only "destroy this card" is left (decision 311).
- Your opponent's "may discard 1 card with [invade-2]. If they do, counter this card" (EBP04-027) is an up-to-1 discard they pick, then an `if` on the bound card.

### M12d-2: T9, M3, two monster plays, a play cost, EBP04-010's replacement, and three custom handlers (EBP04 done)

The last 12 EBP04 cards and the EBP04-T01 token. EBP04 is 89 of 89; 361 of 388 cards are implemented.

```typescript
type Trigger = ...
  | { on: "returnedToHand"; whose: PlayerRef }   // a card from that player's discard pile to their hand, once per card (EBP04-073)
  | { on: "linkBroken" };                        // put into standby only by a link (EBP04-067), never by an event

type Effect = ...
  | { effect: "retrigger"; keyword: "enter"; target: Selector };   // T9 (F13, Q30, EBP04-041)

type Modifier = ...
  | { flag: "staysInStrategyZone"; target: Selector };   // M1: not sent away at 7.2.3 (EBP04-089)

replaces { event: ... | "rageReset" }    // E21: the 7.2.4 reset of `what`'s master's rage (EBP04-010)

playRule { ...;
  cost?: Cost;                // M2: the reduction's optional cost, picked with the play (EBP04-045; a discard of 1)
  onlyInZones?: Zone[];       // M2: every play of the card, effect plays included (EBP04-067)
  monsterOnto?: Selector;     // M2 (Q22, Q23): an 8.5 play onto this invading monster, ignoring 8.5.1's rank and trait match
  placeUnderFrom?: Selector;  // with monsterOnto: a monster deck card goes under that monster first (EBP04-012)
}
```

Built differently from the plan:

- M3 needed no new piece: `rank` modifiers whose target is a hand card are read by 8.3.1 already.
- EBP04-010's replacement runs during the 7.2.4 step and may stop for its discard picks: the step asks, applies the replacement as a resolution, and runs again afterwards (as 7.2.3's E21 does).
- The two new monster plays and EBP04-045's cost are fields of the existing actions: `playMonster` carries `underInstanceId` and `playBattle` carries `costCardInstanceId`, one action per card, so a bot or a player picks the card with the play.
- CU: `godzillaEarthLink` and `bindLinked` (EBP04-067), and `inheritedLife` (EBP04-089). Links and Q11 counts are permanent continuous effects, so they are copied, compared for loops and shown like the others.

### M12e: PR and EPR (no new pieces)

The 15 promo cards with their own deck card numbers: EPR-005 and PR-014 (Heat Ray's column destroy), the vanilla monsters PR-001 to PR-003 and PR-006 to PR-010, and EPR-015 to EPR-019. PR is 16 of 16 with EPR-020; 376 of 388 cards are implemented, and only ESC01 and FC01 are left.

- PR-015 and PR-016 run EPR-015's and EPR-016's abilities, since abilities are keyed by deck card number (decision 417).
- "Discard 1 card from your hand. If you do, ..." with no "may" (EPR-018) is a required cost: with an empty hand it can't be paid and the rest doesn't happen (10.5.4.1).
- EPR-016's "If you do, [destroy] this card at the beginning of the end phase" is its optional cost (placing the card under it) and an `until` ability for this turn's end phase (T8).

### M12f: ESC01 (no new pieces)

ESC01's 6 cards, all with pieces built in earlier sets. ESC01 is 6 of 6; 382 of 388 cards are implemented, and only FC01 is left.

- ESC01-001's optional discard of a [godzilla] card is a play cost like EBP04-045's (`costCardInstanceId`, M2): offered whenever the reduced rank can be played, beside the plain play when that is legal too ("you may", Paul, Nov 11, 2026), and any card type with the Godzilla trait can pay.
- ESC01-002 plays the card from the discard pile, binds it, and evolves it (E18); its Evolution search may find nothing (5.8.1.2), and the played card stays.
- ESC01-005's "reveal the top card ... and send it to your discard pile" is a mill (decision 312); the destroy reads the milled card's printed rank through a value reference, and an empty deck destroys nothing.
- ESC01-006's "you may discard your entire hand" is an optional ability whose first effect is the discard, since the rage counts the cards "discarded by this effect"; it adds 1 rage per strategy card, one change per card (decision 334).
- The manual-card examples in the web tests (the ManualPanel test and the e2e `manual` fixture) move from ESC01-003 to FC01-003, which stays manual until M12g (amends decision 389).

### M12g: FC01 (no new pieces)

FC01's 6 cards, all with pieces built in earlier sets. FC01 is 6 of 6, and **all 388 cards in scope are implemented** (with the 5 tokens: every card with text has data; only the Rage cards, which have no text, have no entry).

- FC01-001's "+10,000 to your total counter power" is a `totalCounterPower` modifier while a [fest] battle card is in a zone adjacent to your monster; its Burst is the keyword.
- FC01-002's "discard the top card of your deck" is a mill (E2); a milled battle card lets you return up to 1 monster card from your discard pile (Done is offered, decision 435).
- FC01-003's discard of a card with both [gigan] and [fest] is an optional cost; the search for a [mech] battle card with [invade-2] may find nothing (5.8.1.2).
- FC01-004's rank reduction counts the battle cards in your opponent's zones.
- FC01-005 (Q29): "draw 5 cards from the top of your deck" is `revealTop` 5 with the [fest] cards to the hand and the rest to the discard pile, no reshuffle. "During your counter phase, discard all cards in your hand" fires at the beginning of your counter phase.
- FC01-006 is `cannotBeDestroyedByOpponent` on your battle cards during your opponent's turn while they have 2 or fewer battle cards in their zones.
- Engine fix: when one destroy takes several cards, every card's "cannot be destroyed by your opponent's effects" is read before any of them leaves, so a condition that counts cards (FC01-006) sees the board the destroy started from, not one with some of the cards already gone.
- Tests that need a manual window use `MANUAL_TEST_CARD` (`@gojisim/cards/test-decks`), a made-up card no data file knows, since every real card with text now has data.

### ESD05-005 Engineered Future (Japanese starter, Nov 2026)

A Japanese SD05 card hand-entered ahead of the English ESD05 (Dec 4, 2026), with Paul's translation and rulings (Nov 4, 2026). 389 cards are in scope, all implemented.

```ts
type Amount = ... | { boundCount: string };                // cards bound with `as`, by last known information (10.10)
{ effect: "play"; ...; order?: "highestRank" }              // highest printed rank among the filter's cards; ties to the player
```

- "Choose 3 battle cards in your zones in ascending order of rank and [destroy] them" is a destroy with `count: { exact: 3 }` and `order: "lowestRank"`: the picks go up one rank at a time, ties to the player (X, Q33). With fewer than 3 battle cards, all of them are destroyed.
- A destroy's `as` now binds the cards actually destroyed, not those a replacement (10.9) or protection (1.3.3) kept. No card bound a destroy before this one.
- "If 3 cards are [destroy] this way" is `if` with `{ amount: { boundCount: "destroyed" }, op: ">=", value: 3 }`. `boundCount` counts a destroyed Crystals token too, though it is banished (9.1.4.2) and no longer anywhere a selector looks.
- "Play 1 battle card with the highest rank from your discard pile" is a normal effect play (5.11.1): its [enter] triggers and the player picks the zone. Highest is the printed rank (Mecha-King Ghidorah, rank 23), ties to the player.

### Until the next end phase; this card entered this turn (Nov 18)

```typescript
type Modifier = ...
  | { flag: "cannotEndPhaseAdvance"; target: Selector }  // the target monster doesn't make its end phase
      // advance (7.5.2); invasions and effect advances still happen
type Effect = ...
  | { effect: "grant"; duration: "endOfTurn" | "nextEndPhase"; modifier: Modifier }  // nextEndPhase: ends
      // after the end phase advance step (7.5.2) of the picked cards' master's next end phase
type Condition = ...
  | { thisTurn: "thisEntered" }  // this card was played into its master's zones this turn (12.2)
```

### One zone toward your monster; only empty zones (Nov 18)

```typescript
type ZoneSet = ...
  | { relation: "oneTowardMonster"; of: Anchor; unoccupied?: boolean }  // the zone on the anchor's field
      // numbered 1 toward its owner's monster (+1 when the monster is higher, -1 when lower; none when
      // the monster is in the anchor's zone)
  | { relation: ...; unoccupied: true }  // any relation: only zones with no card that aren't their owner's
      // monster's zone (Q5)
```

### Repelling the end phase advance; the zone 1 lower (Nov 18)

General pieces (no card in the public data uses them yet):

```typescript
type Modifier = ...
  | { flag: "repelsEndPhaseAdvance"; target: Selector; traits?: string[]; token?: string }  // the end
      // phase advance (7.5.2) of its master's own invading monster (with one of `traits`) into the target
      // battle card's zone doesn't happen: the monster retreats 1 zone instead (5.13.2; nothing from
      // zone 1, 5.13.2.1), and when it moved, its master plays `token` in the zone it left (5.11.4).
      // Only the 7.5.2 advance: an invasion or an effect's advance into the zone crushes it as usual (11.3).

type ZoneSet = ...
  | { relation: "oneLowerThan"; of: Anchor }  // the zone numbered 1 lower on the anchor's own field
      // (zone 5 -> 4; none below 1), not 4.4.5.1's "behind"
```

### Shielded from repelling (Nov 18)

```typescript
type Modifier = ...
  | { flag: "shieldsFromRepel"; target: Selector; traits?: string[] }  // while its master's own monster
      // (with one of traits) is in this card's zone, repelsEndPhaseAdvance can't make it retreat: the 7.5.2
      // advance happens as usual
```

### Repelled (Nov 18)

```typescript
type Trigger = ...
  | { on: "repelled"; whose: PlayerRef; as?: string }  // a repelsEndPhaseAdvance made that player's monster
      // retreat (7.5.2); `as` binds the repelling battle card. The advanceRepelled log entry carries it as
      // `by`, and whether the monster moved as `retreated`
```

### Sharing a zone with your monster, entering a zone (Nov 18)

General pieces (no card in the public data uses them yet):

```typescript
type Modifier = ...
  | { flag: "hostsMonster"; target: Selector; traits?: string[] }  // an exception to crush and destroy
      // (11.3): its master's own invading monster (with one of `traits`, when given) can occupy the target
      // battle card's zone without destroying it; another monster still crushes it

type Trigger = ...
  | { on: "monsterEntered"; whose: PlayerRef; into?: ZoneSet; traits?: string[] }  // a monster moves into
      // a zone: once per zone, whatever moved it (an invasion's every step, an advance, a retreat, a counter's
      // move behind, a vertical move); `into` relative to this card, on the mover's own field
      // ("this card's zone" is { relation: "sameNumberAs", of: "this" })
```

### The zone a monster was countered in (Nov 18)

```typescript
type Trigger = ...
  | { on: "countered"; whose: "this" | PlayerRef; zoneAs?: string }  // zoneAs binds the zone the monster
      // was in when countered (6, 7 or 8, before it moves behind, 5.15.1.1) as a zone, for an anchor
      // { bound: zoneAs }; the `counter` log entry carries it as `zone`
```

### [bully] and [buddy] (Nov 18)

```typescript
type KeywordAbility = ...
  | { name: "bully"; traits?: string[]; token?: string }  // this battle card has repelsEndPhaseAdvance
      // (target: this card), with the same traits and token
  | { name: "buddy"; traits?: string[] }  // this battle card has hostsMonster (target: this card)
```

In card text, keyword abilities ([burst-N], [evolution], [awakening-N], [base], [revenge], [resonance],
[bully], [buddy]) show as a bordered tag in the preview, the Deckbuilder detail and the text cards.

### ESD03–ESD05 (Dec 4, 2026): Dominate, zoneOf, a bound total rank, chooseCards

The English starters' pieces (Paul's approval, Dec 4):

```ts
type Gate = /* … */ | { gate: "dominate" };      // your monster in the same zone as, or ahead of, the opponent's
type AmountRead = /* … */ | { zoneOf: "this" };  // the number of the zone this card occupies (its monster's, for the invading monster card)
// mill.count is now an Amount ("send cards equal to the zone number", ESD05-001).
// destroy.target.maxTotalRank: number | ValueRef ("total rank ≤ the discarded card's rank", ESD05-002).
type Effect = /* … */ | {
  effect: "chooseCards";                         // a player picks cards; they're only bound under `as`
  target: Selector; count: Count; chooser: "you" | "opponent"; as: string;
};
type Selector = { /* … */ notBound?: string[] };  // not a card bound under these names (ESD03-008's kept cards)
// revealTop.rest: "discard" | "shuffleIntoDeck" (the rest back into the deck, then shuffled: ESD03-004).
```

- **Dominate** isn't in the Comprehensive Rules yet. It follows the cards' reminder text ("Active if … in the same zone as or a zone ahead of your opponent's monster card"), Paul's ruling of Dec 4 (decision 896). The Deckbuilder's keyword filter lists it from the gate.
- **ESD03-008** ("each player chooses 1 battle card … and [destroy] all other battle cards. First, you declare …") is `chooseCards` for you, then for the opponent, then a `destroy` of every battle card `notBound` to either, all at once.
- **ESD03-004** ("Reveal … equal to the number of the zone this card occupies. Add up to 1 … then return the rest to your deck and shuffle") is `revealTop` with `count: { zoneOf: "this" }` and `rest: "shuffleIntoDeck"`: the cards not taken go back into the deck, hidden again, and the deck is shuffled (5.3).
- **ESD03-006**'s "your opponent's rank Ⅰ monster card's [rage]" is read as a condition: only while their monster card is rank I.

### EBP05 batch 1 (Dec 18, 2026): zone numbers in amounts and rank filters, printed rank

```ts
type AmountRead = /* … */ | { zoneOf: "this" | "yourMonster" };  // "the zone your monster card occupies" (EBP05-061)
type Selector = { /* … */
  rank?: { op: Op; value: number | ValueRef | { zoneOf: "this" | "yourMonster" };
           printed?: true };  // "original rank": the printed rank, before 10.8.1's other layers (EBP05-045)
};
```

- **EBP05-061** ("whose rank is equal to or lower than the number of the zone your monster card occupies") reads the zone number when the play's filter is checked.
- **EBP05-045**'s lock is `cannotPlay` (Q32) on the opponent's hand strategy cards whose printed rank equals this card's zone number, during their turn while they have no strategy card in play.
- **EBP05-066** counts the cards its destroy bound (`boundCount`), which are only those actually destroyed: EBP05-030 sent to the bottom of its deck instead (10.9) isn't one of them.

### EBP05 batches 2–6 (Dec 18, 2026): [overlord], cards from under a stack

```ts
type KeywordAbility = /* … */ | { name: "overlord" };  // official glossary: no further monster card is played as your invading monster
// sendToDiscard (and any effect that moves cards) can take a card from under another card: area "under" (EBP05-035).
```

- **[overlord]** (EBP05-005, -019), from the official glossary until the Comprehensive Rules add it. While an [overlord] card is the invading monster, no monster card is played onto it: neither the 8.5 hand plays (rank, Burst or a card's own rule) nor an effect's `playMonster`. A deck with an [overlord] card in its main deck fails "Overlord" ("can only be put in your monster deck"). The printed icon counts for a card without data yet. Its missing invasion icon only means that, in a hand, it pays for an invasion that advances 0 zones (1.3.2.2).
- A counter needs no Overlord rule: the next monster is one rank higher (5.15.1.2), and Overlord cards are rank IV.
- The bot's deck guess draws [overlord] cards only for the monster deck.

### #693 gaps: once per turn (Dec 18, 2026)

```ts
type TriggeredAbility = { /* … */ oncePerTurn?: true };  // EBP05-013
```

- **EBP05-013 Ghidorah**: "This ability activates only once per turn". A once-per-turn ability doesn't trigger again once it has resolved this turn (a `resolveAbility` entry for it since the turn's `beginTurn`), or while it waits in standby. One rage change of 2 is one event, so it still mills 2, as the card's reminder says.
### #693 gaps: without a trait, a rage floor (Dec 18, 2026)

```ts
type Selector = { /* … */ notTraits?: string[] };                              // none of these traits (EBP05-005)
type Modifier = /* … */ | { flag: "rageFloor"; target: Selector; value: number };  // its rage can't go below value
```

- **EBP05-005 Godzilla (2026)** (the [overlord] rank IV):
  - "[destroy] all battle cards that do not have [godzilla] in each player's zones" is a destroy of both players' battle cards with `notTraits: ["Godzilla"]`.
  - "This card's [rage] cannot be reduced below 3" is `rageFloor` 3 on its monster. A `rage` or `setRage` effect that would lower that rage further leaves it at 3, logged `rageProtected` (1.3.3). The gates are your opponent's turn and Dominate.
### #693 gaps: hands to decks, draw up to (Dec 18, 2026)

```ts
{ effect: "returnHandToDeck"; player: EffectPlayer }        // the whole hand into the deck, then a shuffle (5.3); only the count is logged
{ effect: "drawUpTo"; player: EffectPlayer; size: number }  // draw until the hand has `size` cards (5.4.2)
```

- **EBP05-054 Gaze of Godzilla**: "Each player returns all the cards in their hand to their deck and shuffles. Then, your opponent draws cards until they have 3 cards in their hand." The log entry (`handToDeck`) carries only how many cards moved, so a hand's cards stay hidden; the battle log reads "returns N cards from their hand to their deck".
### #693 gaps: reveal from the monster deck (Dec 18, 2026)

```ts
{ effect: "revealMonsterDeck"; rank: 1 | 2 | 3 | 4; as?: string }  // reveal your monster deck card of that rank (5.10) and bind it
```

- **EBP05-053 Pulse of Destruction**: "Reveal the rank IV card in your monster deck. If it has [invade-2] or [overlord], draw 1 card." The revealed card goes in `state.revealed` until the effect ends (5.10.1.1); an `if` on the bound card's `invadeIcon` or `keyword` decides the draw. Its second text is a counter phase trigger on the opponent's turn (Q9, Q10), from existing conditions.
### #693 gaps: by the source card's type (Dec 18, 2026)

```ts
type Modifier = /* … */
  | { flag: "cannotBeDestroyedByOpponent"; target: Selector; bySourceType?: "Monster" | "Battle" | "Strategy" }
  | { flag: "discardStays"; player: PlayerRef; bySourceType?: "Monster" | "Battle" | "Strategy" };
```

- An effect's source card type is read from its ability id (`EBP05-063#destroy-lowest` → that card's type) in the game's card catalog; a rule action (crush, overload) has none.
- **EBP05-040 Destoroyah Perfect Form**: Awakening 6, not destroyed by the opponent's *monster* cards' effects; Awakening 8, by none of their effects.
- **EBP05-020 King Ghidorah (1965)**: "Your discard pile cannot be returned to your deck by your opponent's battle card effects": `returnDiscardToDeck` by such an effect only shuffles (the card's reminder).
- EBP05-046 ("whenever your opponent draws cards by a battle card's effect", +1 rage per card) needs a per-card draw trigger as well and stays in #693.
### #693 gaps: a play granted by the host (Dec 18, 2026)

```ts
type Modifier = /* … */ | { flag: "hostsOnTopPlay"; target: Selector; what: Selector };  // EBP05-031
```

- **EBP05-031 Baby Godzilla**: "You can play [little-godzilla] battle cards from your hand by ignoring their rank and placing them on top of this card." The host carries the flag; `onTopPlays` offers each hand card its `what` picks a play on top of the host (3.2.5), with the rank ignored. The card being played needs no data of its own.
### #693 gaps: not advanced by the opponent (Dec 18, 2026)

```ts
type Modifier = /* … */ | { flag: "cannotBeAdvancedByOpponent"; target: Selector };  // EBP05-012
```

- **EBP05-012 Destoroyah Perfect Form**: "does not advance by your opponent's effects". It's like `cannotBeMovedByOpponent`, but only an advance effect is stopped (1.3.3): it can still retreat or be moved behind, and its own invasions and end phase advance are as usual.
### #693 gaps: any trait (Dec 18, 2026)

```ts
type Selector = { /* … */ hasTrait?: true };  // the card has at least one trait, after errata (EBP05-022)
```

- **EBP05-022 RESTRICTED ZONE GINZA, TOKYO**: "If you have a strategy card with a trait in play" counts your strategy cards with `hasTrait`.
### #693 gaps: half the rage (Dec 18, 2026)

```ts
{ effect: "setRage"; player: EffectPlayer; value: number | { half: "up" } }  // half that player's rage, rounded up (EBP05-062)
```

- **EBP05-062 Gravity Beam**: "Your opponent's [rage] becomes half its current value, rounded up": 8 becomes 4, 3 becomes 2. A rage its opponent's effects can't reduce stays (1.3.3), as with any `setRage` that lowers it.

### #693 gaps: Godzilla Tower (Dec 18, 2026)

```ts
type AmountRead = /* … */ | { closestColumnCounterPower: true };  // the closest opponent battle card in this card's column
type Modifier = /* … */ | { flag: "cannotMove"; target: Selector };  // effects can't move or swap it
```

- **EBP05-044 Godzilla Tower**: "This card does not move" is `cannotMove`: `moveBattle` and `swap` leave it out, and it can still be destroyed. "+3,000 in the same column as your opponent's monster card" uses existing pieces. "[your-turn] Add the counter power of the closest opponent's battle card in the same column" is the amount `closestColumnCounterPower`: of the opponent's two zones in the column (4.4.5.4), the higher-numbered one is by the centre line (4.4.5.5.1) and comes first, the other only when it is empty (rulings to confirm Q46). A read inside another read gives 0, so two such cards can't loop.
### #693 gaps: draws by a card's effect (Dec 18, 2026)

```ts
type Trigger = /* … */ | { on: "drew"; whose: PlayerRef; bySourceType?: "Monster" | "Battle" | "Strategy"; countAs?: string };
type Binding = /* … */ | { kind: "count"; n: number };  // read by the `boundCount` amount
```

- **EBP05-046 King Ghidorah (2026)**: "If this card is in zone 8, whenever your opponent draws cards by a battle card's effect, increase your monster card's [rage] by 1" per card drawn. The trigger matches a `draw` log entry of that player made by an effect whose ability id names a card of `bySourceType`; `countAs` binds how many were drawn, and the `rage` effect's `boundCount` reads it. A draw with no ability (the draw phase) never matches.

### #693 gaps: losing abilities (Dec 18, 2026)

```ts
type Modifier = /* … */ | { flag: "losesAbilities"; target: Selector };  // EBP05-060
```

- **EBP05-060 Bonds of Kinship**: "[opponent-turn] Your [godzilla] monster cards lose their abilities". `abilitiesOf` gives a target card no abilities while the flag is in force: keywords included, and `hasKeyword` no longer falls back to its printed icons.
- **The hot path stays cheap:** whether the game's card catalog holds a `losesAbilities` card is worked out once per catalog object (the catalog is only ever replaced, decision 168), and the last catalog's answer is kept, so most calls cost one comparison. Only when it does is the removal set worked out: once per state until its log grows, from the cards in play, with gates, conditions and targets read with the printed abilities (a reentrancy guard, so no loop). Nothing is kept on the state.
- Its other texts are a play rule ("ignoring its rank" with a rank IV [godzilla] monster) and +10,000 total counter power with a Baby Godzilla, Little Godzilla or Godzilla Jr. battle card.

### #693 gaps: stacks under a strategy card (Dec 18, 2026)

```ts
type Trigger = /* … */ | { on: "leftStrategyZone" };                     // EBP05-058
type Effect = /* … */
  | { effect: "placeStacksUnder"; target: Selector }                     // EBP05-058
  | { effect: "playStacksFromUnder" };                                    // EBP05-058
```

- **EBP05-058 Crystal Prison**, with Monarch's rulings from CR v1.2 (Dec 18):
  - `placeStacksUnder` moves each target battle card's whole stack under this strategy card (`StrategyPlacement.under`), keeping its order (3.2.2, 3.2.4).
  - They become new cards (4.1.4), so nothing from the field comes along, such as an Evolution's play.
  - A battle token disappears (9.1.4.2).
- **Leaving.** The stacks leave with the card by every way out of a strategy zone: the 7.2.3 discard, a destroy, check timing (11.4.1, 11.5.1), an effect moving it, and the manual override.
  - Stacked cards move with it (3.2.4), so they go to their owner's discard pile, in order. Anything that reads or counts the pile sees them there.
  - `PlayerState.waitingStacks` names them by instance id, and `leftStrategyZone` is logged. Its "when this card leaves" ability then triggers from its last known information.
  - With nothing under it, nothing is logged, so other strategy cards' games don't change.
- **`playStacksFromUnder`** plays each named stack still in the discard pile as it is, in a zone its owner picks (5.11.1, not the monster's zone). The top card is a fresh play, so [enter] can trigger.
  - An occupied zone overloads at check timing (11.5.1).
  - A card that left the pile meanwhile isn't played.
  - A stack with no zone it can be played in stays in the pile (1.3.2: nothing happens).
- **Public.** The cards under a strategy card are public. The player view, the bot's determinize and the card-count invariant read them through `strategyAreaCards`.
