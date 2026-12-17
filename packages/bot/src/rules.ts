import type { TraceSink } from "./trace";
import { getCardAbilities, getCardTraits } from "@gojisim/cards";
import { evaluate } from "./evaluate";
import {
  hasRevenge,
  invasionWinsNextTurn,
  recursFromDiscard,
} from "./cardRules";
import {
  type Action,
  advanceToDecision,
  applyAction,
  behind,
  type CardInstance,
  counterPowerOf,
  type GameState,
  getLegalActions,
  getThreat,
  handPlayRankOver,
  isBattle,
  type PlayerId,
  type PlayerState,
  sameColumn,
  type ZoneNumber,
} from "@gojisim/engine";

/**
 * The play rules for Hard (#175, Nov 2), from the #170 study. Read from card
 * conditions, never card names, so they apply to every deck. They act only at the search root,
 * like M13a's pruning: judged once per decision on the first determinization from public
 * information (the bot's own hand, both boards). Hard rules leave actions out (`dead`); soft ones
 * give a root action a prior bonus (`bonus`, added to its `priorVisits` value). Play-outs and the
 * evaluation are unchanged.
 *
 * 1. Stack a same-rank monster card (8.5.1) when a card wants a stack size it doesn't have yet.
 *    Nov 18 decision (`stackEveryTurn`): every turn the stack can be made, except in a deck with
 *    GAM EBP01-073, which discards toward GAM's 8 or more instead.
 * 2. Hold one monster card per rank that can still be played on top for its ability (#189: also
 *    when a cost is paid by discarding from hand, 5.7.1).
 * 3. Discard every other monster card for rage (8.4.1): no pass while one can go. Nov 19 decision
 *    (`rageOrStack`): no pass while one can go to rage or be stacked (8.5.1), except one card
 *    exactly one rank up with its own ability and a shared trait (`oneRankUp`), kept for the
 *    rank-up unless one more rage likely stops the opponent's counter next turn.
 * 4. Counter-only strategies: held until the counter is made (with the others still playable),
 *    then preferred (a prior: one if one makes it, both if it takes two).
 * 5. "Same column as the opponent's monster" battle cards go in that column.
 * 6. Zone-boosted battle cards go in their zone: a prior, never away from an open own zone 8
 *    while the opponent can invade next turn; a plain stat boost in a zone (#189) is a prune
 *    while your zone 8 isn't exposed.
 */

/**
 * Rule 3's exception (Nov 19, `rageOrStack`): the one monster card in hand exactly one rank above
 * the invading monster with its own ability and a shared trait (rule 2's test, a rank up), kept
 * for after the rank-up. The first by instance id; none if rule 2 already holds it.
 */
export function oneRankUp(
  state: GameState,
  me: PlayerState,
  held: ReadonlySet<string>,
): CardInstance | undefined {
  const active = cardOf(state, topOf(me.invadingMonsterZone));
  if (!active || active.rank === null) return undefined;
  const traits = new Set(getCardTraits(active));
  return [...me.hand]
    .sort((a, b) => a.instanceId.localeCompare(b.instanceId))
    .find((c) => {
      const data = cardOf(state, c);
      return (
        !held.has(c.instanceId) &&
        data?.type === "Monster" &&
        data.rank === (active.rank ?? 0) + 1 &&
        abilitiesOf(data).length > 0 &&
        getCardTraits(data).some((t) => traits.has(t))
      );
    });
}

/** Rule 3's new form (Nov 19): its switch, and its read of the opponent's next-turn counter. */
export interface RageOrStack {
  /** Whether discarding this card for rage likely stops the opponent's counter next turn. */
  rageStopsCounter: (rage: Action) => boolean;
}

/** Rule 1's exception (Nov 18): GAM, whose deck discards its monster cards rather than stacking them. */
export const GAM = "EBP01-073";
/** GAM's play requirement: this many monster cards in your discard pile (#182). */
export const GAM_MONSTERS = 8;

/** The play rules' own switches, beside `collectorRage`. */
export interface PlayRuleOptions {
  /** `stackEveryTurn` (Nov 18): rule 1 favors a stack every turn; `false` only when wanted. */
  stackEveryTurn?: boolean;
  /** The bot's deck has GAM EBP01-073 (rule 1's exception). */
  gam?: boolean;
  /** Rule 3's new form (`rageOrStack`, Nov 19); left out, the old form. */
  rageOrStack?: RageOrStack | undefined;
  /** `rageHoldLoose` (Paul, Dec 6): rule 2 doesn't hold a card from rage while your rage is under 2. */
  rageHoldLoose?: boolean;
  /**
   * `stackFirst` (Paul, Dec 14, R-85 #665): a monster card that can be stacked on your monster now
   * isn't discarded for rage (stacking gives the same rage, 8.5.1.1).
   */
  stackFirst?: boolean;
  /**
   * `stackFirstGam` (Paul, Dec 14, R-85 #665): stack first holds in a GAM deck too, as Paul's rule
   * reads; `false` brings back the GAM exception (rage discards until GAM's 8 monster cards).
   */
  stackFirstGam?: boolean;
  /**
   * `stackFirstSameName` (R-87 #670; a tester, Dec 15): stack first's exception for a card whose
   * [enter] places same-name cards from your discard pile under itself (King Ghidorah (1965)
   * EBP02-046): while another copy is in your hand, its rage discard stays (it feeds the copy that
   * enters later).
   */
  stackFirstSameName?: boolean;
  /**
   * `heatRayHold` (R-89 #672; a tester, Dec 15): a strategy that only destroys the opponent's
   * battle cards in your monster's column gets a prior penalty while this turn's invasion can't win.
   */
  heatRayHold?: boolean;
  /**
   * `placeByJob` (R-90 #673; a tester, Dec 15): play rule 9 places battle cards by their job, as
   * prior leans (see `placeByJobs`).
   */
  placeByJob?: boolean;
}

/** The prior bonus a rule-preferred root action gets, in evaluation units. */
export const RULE_BONUS = 0.15;
/** R-89 (#672): play rule 8's prior penalty, the size of the usual bonus. */
export const HEAT_RAY_PENALTY = -RULE_BONUS;

type Json = Record<string, unknown>;
type Card = GameState["cards"][number];

const abilitiesOf = (card: Card | undefined): Json[] =>
  card
    ? (getCardAbilities(card.deckCardNumber).abilities as unknown as Json[])
    : [];

/**
 * R-89 (#672): a card whose every ability, when placed in a strategy zone, only destroys the
 * opponent's battle cards in your monster's column (Heat Ray ESD01-016).
 */
export function columnClearer(card: Card | undefined): boolean {
  const abilities = abilitiesOf(card);
  if (abilities.length === 0) return false;
  return abilities.every((ab) => {
    const trigger = ab["trigger"] as Json | undefined;
    const effects = ab["effects"] as Json[] | undefined;
    if (trigger?.["on"] !== "placedInStrategyZone" || !effects?.length)
      return false;
    return effects.every((e) => {
      const select = (e["target"] as Json | undefined)?.["select"] as
        Json | undefined;
      const zones = select?.["zones"] as Json | undefined;
      return (
        e["effect"] === "destroy" &&
        select?.["owner"] === "opponent" &&
        select["type"] === "Battle" &&
        zones?.["relation"] === "sameColumnAs" &&
        zones["of"] === "yourMonster"
      );
    });
  });
}

/**
 * R-89 (#672): whether your invasion this turn can win (5.13.1.1.2): your monster's zone plus the
 * best invasion icon among the cards in your hand passes zone 8.
 */
export function invasionCanWinNow(
  state: GameState,
  me: GameState["players"][number],
): boolean {
  const at = me.monsterPosition;
  if (at === null || at === undefined) return false;
  const icon = Math.max(
    0,
    ...me.hand.map((c) => state.cards[c.cardId]?.invadeZones ?? 0),
  );
  return icon > 0 && at + icon >= 9;
}

/**
 * R-90 (#673): the zones where your own monster crushes your battle cards (11.3.2-11.3.3): the
 * zones an invasion this turn takes it into (up to the best icon in your hand, short of zone 8),
 * and the zone behind it, which it steps back into when countered from zone 6 or beyond (5.15.1.1,
 * 4.4.5.1).
 */
export function crushZones(state: GameState, me: PlayerState): Set<ZoneNumber> {
  const at = me.monsterPosition;
  const zones = new Set<ZoneNumber>();
  if (at === null) return zones;
  const icon = Math.max(
    1,
    ...me.hand.map((c) => state.cards[c.cardId]?.invadeZones ?? 0),
  );
  for (let z = at + 1; z <= Math.min(at + icon, 7); z++)
    zones.add(z as ZoneNumber);
  const back = behind(at);
  if (back !== null) zones.add(back);
  return zones;
}

/**
 * Play rule 9 (R-90 #673, `placeByJob`; a tester, Dec 15), all prior leans:
 * 1. a [revenge] card (Dorat) is favored in a crush zone: its revenge fires when your own monster
 *    crushes it (11.3.3);
 * 2. any other battle card is leaned against in a crush zone (crushed for nothing);
 * 3. against an invasion that can win next turn, with one of your column cards (e.g. Mecha-King
 *    Ghidorah EBP02-068: "they cannot invade") already in their monster's column, a second column
 *    card is favored in that column's other, empty zone (4.4.5.4: your 3 and 8 with their 8). A
 *    single-target removal then can't open the way; only a column wipe can;
 * 4. a battle card onto one of yours that doesn't come back from the discard pile is leaned against:
 *    the overload destroys the one under it (11.5.1).
 */
function placeByJobs(
  state: GameState,
  actions: readonly Action[],
  me: PlayerState,
  opponent: PlayerState,
  monster: (a: Action) => Card | undefined,
  favor: (a: Action) => void,
  lean: (a: Action) => void,
): void {
  const crush = crushZones(state, me);
  const oppAt = opponent.monsterPosition;
  const inTheirColumn = (zone: ZoneNumber) =>
    oppAt !== null &&
    sameColumn({ player: me.id, zone }, { player: opponent.id, zone: oppAt });
  const topIn = (zone: ZoneNumber) => {
    const stack = me.zones[zone].at(-1);
    return stack ? cardOf(state, topOf(stack)) : undefined;
  };
  const columnHeld =
    oppAt !== null &&
    invasionWinsNextTurn(state, me.id) &&
    ([1, 2, 3, 4, 5, 6, 7, 8] as ZoneNumber[]).some(
      (z) => inTheirColumn(z) && columnCard(topIn(z)),
    );
  for (const a of actions) {
    if (a.type !== "playBattle") continue;
    const card = monster(a);
    if (!card) continue;
    const under = topIn(a.zone);
    if (columnHeld && !under && columnCard(card) && inTheirColumn(a.zone)) {
      favor(a);
      continue;
    }
    if (under && isBattle(under) && !recursFromDiscard(under.deckCardNumber)) {
      lean(a);
      continue;
    }
    if (a.zone === 8 || !crush.has(a.zone)) continue;
    if (hasRevenge(card.deckCardNumber)) favor(a);
    else lean(a);
  }
}

/** Every object nested anywhere in an ability (conditions sit at several depths). */
function nested(value: unknown, out: Json[] = []): Json[] {
  if (Array.isArray(value)) for (const v of value) nested(v, out);
  else if (value && typeof value === "object") {
    out.push(value as Json);
    for (const v of Object.values(value)) nested(v, out);
  }
  return out;
}

function players(state: GameState, id: PlayerId): [PlayerState, PlayerState] {
  const me = state.players.find((p) => p.id === id);
  const other = state.players.find((p) => p.id !== id);
  if (!me || !other) throw new Error(`Unknown player ${id}`);
  return [me, other];
}

const topOf = <T>(stack: readonly T[]): T | undefined =>
  stack[stack.length - 1];

const cardOf = (
  state: GameState,
  c: CardInstance | undefined,
): Card | undefined => (c ? state.cards[c.cardId] : undefined);

const handCard = (me: PlayerState, id: string | undefined) =>
  id ? me.hand.find((c) => c.instanceId === id) : undefined;

const actionCard = (a: Action): string | undefined =>
  (a as { cardInstanceId?: string }).cardInstanceId;

// ---------------------------------------------------------------------------------------------
// Card conditions

/** Rule 1: the stack sizes a card's abilities ask for (`count under stackOf … ≥ N`). */
export function stackWants(card: Card | undefined): number[] {
  return nested(abilitiesOf(card)).flatMap((o) => {
    const count = o["count"] as Json | undefined;
    return count &&
      count["area"] === "under" &&
      (count["stackOf"] === "this" || count["stackOf"] === "yourMonster") &&
      (o["op"] === ">=" || o["op"] === "==") &&
      typeof o["value"] === "number"
      ? [o["value"] as number]
      : [];
  });
}

/**
 * #195: an opponent's ability that lets us discard up to one card for it, and then counters its
 * owner's monster if we did ("as" a binding the counter checks). Read from ability data; only
 * Gigan (2004) EBP04-027's `opponent-counter` has this shape today.
 */
export function counterOffer(abilityId: string | null): boolean {
  if (!abilityId) return false;
  const [number, id] = abilityId.split("#");
  const ability = (
    getCardAbilities(number ?? "").abilities as unknown as Json[]
  ).find((a) => a["id"] === id);
  const effects = (ability?.["effects"] as Json[] | undefined) ?? [];
  const discard = effects.find(
    (e) =>
      e["effect"] === "discard" &&
      e["chooser"] === "opponent" &&
      typeof e["as"] === "string" &&
      (e["count"] as Json | undefined)?.["upTo"] !== undefined,
  );
  if (!discard) return false;
  return JSON.stringify(effects).includes('"effect":"counter","player":"you"');
}

/** Rule 4: a strategy whose only abilities change counter power (God of Destruction's Counterattack). */
export function counterOnly(card: Card | undefined): boolean {
  const abilities = abilitiesOf(card);
  return (
    card?.type === "Strategy" &&
    abilities.length > 0 &&
    abilities.every(
      (a) =>
        a["kind"] === "continuous" &&
        ((a["modifiers"] as Json[] | undefined) ?? []).every(
          (m) =>
            m["stat"] === "totalCounterPower" || m["stat"] === "counterPower",
        ),
    )
  );
}

/** Rule 5: a card that works in the same column as the opponent's monster. */
export function columnCard(card: Card | undefined): boolean {
  return nested(abilitiesOf(card)).some(
    (o) => o["relation"] === "sameColumnAs" && o["of"] === "opponentMonster",
  );
}

/** Rule 6: the zones a card is boosted in (`zoneOf this in [zones]`), or none. */
export function boostedZones(card: Card | undefined): ZoneNumber[] {
  for (const o of nested(abilitiesOf(card)))
    if (o["zoneOf"] === "this" && Array.isArray(o["in"]))
      return o["in"] as ZoneNumber[];
  return [];
}

/**
 * Rule 6's prune (#189): the zones a card's plain stat boost needs, or none. A plain boost
 * is a continuous ability whose own condition is `zoneOf this in [zones]` and whose modifiers
 * all change counter power or threat (Godzilla (1972) EBP02-061: +3000 in zone 8). Other zone
 * conditions (triggers, protection, replacements) keep the prior.
 */
export function statBoostZones(card: Card | undefined): ZoneNumber[] {
  for (const a of abilitiesOf(card)) {
    const condition = a["condition"] as Json | undefined;
    const modifiers = a["modifiers"] as Json[] | undefined;
    if (
      a["kind"] === "continuous" &&
      condition?.["zoneOf"] === "this" &&
      Array.isArray(condition["in"]) &&
      modifiers &&
      modifiers.length > 0 &&
      modifiers.every(
        (m) => m["stat"] === "counterPower" || m["stat"] === "threat",
      )
    )
      return condition["in"] as ZoneNumber[];
  }
  return [];
}

// ---------------------------------------------------------------------------------------------
// The board

/** Whether `player`'s counter succeeds now (7.4.3: total counter power at least the threat). */
export function counters(state: GameState, player: PlayerId): boolean {
  const [me, opponent] = players(state, player);
  return counterPowerOf(state, me) >= getThreat(state, opponent.id);
}

/**
 * Rule 2: the monster cards in hand to hold: each has its own ability, shares a trait with the
 * invading monster and has a rank at or above it, so it can still be played on top (8.5.1). At
 * most one per rank: extra copies go to rage. #346 (`collectorRage`): a card whose
 * [enter] puts its same-name cards from your discard pile under it (King Ghidorah (1965)
 * EBP02-046) isn't held while another copy is in your monster deck, hand or monster stack: raging
 * it powers that copy.
 */
export function heldCards(
  state: GameState,
  me: PlayerState,
  collector = true,
): Set<string> {
  const active = cardOf(state, topOf(me.invadingMonsterZone));
  const held = new Set<string>();
  if (!active || active.rank === null) return held;
  const traits = new Set(getCardTraits(active));
  const ranks = new Set<number>();
  for (const c of [...me.hand].sort((a, b) =>
    a.instanceId.localeCompare(b.instanceId),
  )) {
    const data = cardOf(state, c);
    if (
      data?.type !== "Monster" ||
      data.rank === null ||
      data.rank < active.rank ||
      abilitiesOf(data).length === 0 ||
      !getCardTraits(data).some((t) => traits.has(t)) ||
      ranks.has(data.rank) ||
      (collector && collectsOwnName(data) && otherCopy(state, me, c))
    )
      continue;
    ranks.add(data.rank);
    held.add(c.instanceId);
  }
  return held;
}

/** #346: an [enter] that puts this card's same-name cards from your discard pile under it. */
function collectsOwnName(card: Card): boolean {
  return abilitiesOf(card).some(
    (ability) =>
      ability["kind"] === "triggered" &&
      ((ability["effects"] as Json[] | undefined) ?? []).some((effect) => {
        const target = effect["target"] as Json | undefined;
        return (
          effect["effect"] === "placeUnder" &&
          target?.["area"] === "discard" &&
          target["name"] === card.name
        );
      }),
  );
}

/** #346: another copy of `card`'s name in your monster deck, hand or monster stack. */
function otherCopy(
  state: GameState,
  me: PlayerState,
  card: CardInstance,
): boolean {
  const name = cardOf(state, card)?.name;
  return [...me.monsterDeck, ...me.hand, ...me.invadingMonsterZone].some(
    (c) => c.instanceId !== card.instanceId && cardOf(state, c)?.name === name,
  );
}

/** Rule 1: whether a card in play, in hand or in the monster deck wants a bigger stack. */
function stackWanted(state: GameState, me: PlayerState): boolean {
  const under = me.invadingMonsterZone.length - 1;
  const cards = [
    ...me.invadingMonsterZone,
    ...me.hand,
    ...me.monsterDeck,
    ...Object.values(me.zones).flat(2),
  ];
  return cards.some((c) => stackWants(cardOf(state, c)).some((n) => under < n));
}

/** Rule 4: the counter is made with this strategy and the counter-only ones still playable. */
export function counterMadeWith(
  state: GameState,
  action: Action,
  player: PlayerId,
): boolean {
  let s = advanceToDecision(applyAction(state, action));
  if (s.result !== null) return true;
  for (let n = 0; n < 4 && !counters(s, player); n++) {
    if (s.pendingChoice) break;
    const [me] = players(s, player);
    const next = getLegalActions(s, player).find(
      (a) =>
        a.type === "activateStrategy" &&
        counterOnly(cardOf(s, handCard(me, a.cardInstanceId))),
    );
    if (!next) break;
    s = advanceToDecision(applyAction(s, next));
    if (s.result !== null) return true;
  }
  return counters(s, player);
}

/** Rule 6's exception: your zone 8 has no battle card and the opponent's monster can reach it next turn. */
function zone8Exposed(
  state: GameState,
  me: PlayerState,
  opponent: PlayerState,
) {
  const blocked = me.zones[8].some((stack) =>
    isBattle(cardOf(state, topOf(stack))),
  );
  return !blocked && (opponent.monsterPosition ?? 1) >= 6;
}

export interface RuleVerdict {
  /** Root action keys left out (hard rules), as long as another action stays. */
  dead: Set<string>;
  /**
   * #189: the actions the hard rules rule out, by identity. Copies of a card share a key, so a
   * key is in `dead` only when every action with it is ruled out; the search's final pick (and
   * a blunder) takes an action with the same key that isn't, so a spare copy goes, not the held
   * one.
   */
  killed: Set<Action>;
  /** Root action keys with a prior bonus (soft rules). */
  bonus: Map<string, number>;
}

/** The play rules on the root's actions for `player` (#175). */
/**
 * Play rule 3, stack first (Paul, Dec 14, R-85 #665, `stackFirst`): the rage discards of monster
 * cards that can be played on top of your monster now (stacking gives the same rage, 8.5.1.1). With
 * `gamException`, a GAM deck keeps them until its discard pile holds GAM's 8 monster cards (the
 * caller passes it only while `stackFirstGam` is off). Card rule 9 doesn't free
 * these either: the stack makes the same counter power.
 */
export function stackFirstRage(
  state: GameState,
  actions: readonly Action[],
  player: PlayerId,
  gamException: boolean,
  /** R-87 (#670, `stackFirstSameName`): leave a same-name feeder's rage discard alone. */
  sameNameException = false,
): Set<Action> {
  const me = state.players.find((p) => p.id === player);
  if (!me) return new Set();
  // R-87: a same-name feeder with another copy in hand (the discard feeds the later copy).
  const fedLater = (a: Action) => {
    if (!sameNameException || a.type !== "gainRage") return false;
    const card = cardOf(
      state,
      me.hand.find((h) => h.instanceId === a.cardInstanceId),
    );
    if (!card || !feedsFromDiscard(card)) return false;
    return (
      me.hand.filter((h) => cardOf(state, h)?.name === card.name).length >= 2
    );
  };
  const fed =
    me.discard.filter((c) => cardOf(state, c)?.type === "Monster").length >=
    GAM_MONSTERS;
  if (gamException && !fed) return new Set();
  return new Set(
    actions.filter(
      (a) =>
        a.type === "gainRage" &&
        !fedLater(a) &&
        actions.some(
          (b) =>
            b.type === "playMonster" && b.cardInstanceId === a.cardInstanceId,
        ),
    ),
  );
}

/**
 * R-87 (#670): whether a card's [enter] places cards with its own name from your discard pile
 * under itself (King Ghidorah (1965) EBP02-046), read from the card data.
 */
export function feedsFromDiscard(card: Card | undefined): boolean {
  if (!card) return false;
  return abilitiesOf(card).some((ab) => {
    const trigger = ab["trigger"] as Json | undefined;
    if (trigger?.["on"] !== "enter") return false;
    return ((ab["effects"] as Json[] | undefined) ?? []).some((e) => {
      const target = e["target"] as Json | undefined;
      return (
        e["effect"] === "placeUnder" &&
        target?.["owner"] === "you" &&
        target["area"] === "discard" &&
        target["name"] === card.name
      );
    });
  });
}

export function applyRules(
  state: GameState,
  actions: readonly Action[],
  player: PlayerId,
  keyOf: (action: Action) => string,
  /** `collectorRage` (#346): rule 2's exception for a same-name collector; `false` is off. */
  collector = true,
  /** #478: where each rule reports the moves it removed or favored (it changes nothing). */
  trace?: TraceSink,
  options: PlayRuleOptions = {},
): RuleVerdict {
  const {
    stackEveryTurn = true,
    gam = false,
    rageOrStack,
    rageHoldLoose = false,
    stackFirst = false,
    stackFirstGam = false,
    stackFirstSameName = false,
    heatRayHold = false,
    placeByJob = false,
  } = options;
  const killed = new Set<Action>();
  // #478: each kill and bonus remembers its rule, reported once the verdict stands.
  const byRule: {
    id: string;
    effect: "removed" | "favored" | "against";
    action: Action;
  }[] = [];
  const kill = (a: Action, id: string) => {
    killed.add(a);
    byRule.push({ id, effect: "removed", action: a });
  };
  const bonus = new Map<string, number>();
  // Every hard rule leaves at least one action that isn't conceding (#189: conceding counted, so
  // a turn with every real action ruled out kept the prunes and fell back to a random pick).
  const verdict = (): RuleVerdict => {
    const keys = new Map<string, boolean>();
    for (const a of actions)
      keys.set(keyOf(a), (keys.get(keyOf(a)) ?? true) && killed.has(a));
    const dead = new Set([...keys].filter(([, all]) => all).map(([k]) => k));
    const alive = actions.some(
      (a) => a.type !== "concede" && !dead.has(keyOf(a)),
    );
    if (trace) {
      const groups = new Map<string, Action[]>();
      for (const n of byRule)
        if (alive || n.effect !== "removed") {
          const k = `${n.effect}\u0000${n.id}`;
          groups.set(k, [...(groups.get(k) ?? []), n.action]);
        }
      for (const [k, list] of groups) {
        const [effect, id] = k.split("\u0000") as [
          "removed" | "favored" | "against",
          string,
        ];
        trace.rule(id, effect, list);
      }
    }
    return alive
      ? { dead, killed, bonus }
      : { dead: new Set(), killed: new Set(), bonus };
  };
  const choice = state.pendingChoice;
  // #189, rule 2 in choices: a cost paid by discarding from hand (5.7.1) leaves the held cards
  // while another option stays (another card, or declining the cost).
  if (choice) {
    if (choice.player !== player) return verdict();
    // #195 (counter Gigan out of rank 1 as quickly as possible): the opponent's card offers
    // to counter its own monster if we discard a card for it (Gigan (2004) EBP04-027 rank 1).
    // Declining is pruned while a card can pay, and only the cheapest card stays: one with no
    // legal play now (8.2.1), then the one whose loss leaves our evaluation highest.
    if (choice.options.some((o) => counterOffer(o.abilityId))) {
      const pays = actions.filter(
        (a) => a.type === "choose" && a.optionId !== "done",
      );
      if (pays.length === 0) return verdict();
      for (const a of actions)
        if (a.type === "choose" && a.optionId === "done")
          kill(a, "play rule #195");
      const unplayable = pays.filter(
        (a) =>
          a.type === "choose" &&
          (handPlayRankOver(state, player, a.optionId) ?? 0) > 0,
      );
      const from = unplayable.length > 0 ? unplayable : pays;
      const value = (a: Action) =>
        evaluate(advanceToDecision(applyAction(state, a)), player);
      const best = from.reduce((x, y) => (value(y) > value(x) ? y : x));
      for (const a of pays) if (a !== best) kill(a, "play rule #195");
      return verdict();
    }
    if (choice.rule !== "5.7.1") return verdict();
    const [me] = players(state, player);
    const held = heldCards(state, me, collector);
    for (const a of actions)
      if (a.type === "choose" && held.has(a.optionId)) kill(a, "play rule 2");
    return verdict();
  }
  if (state.turnPlayer !== player) return verdict();
  const [me, opponent] = players(state, player);
  const held = heldCards(state, me, collector);
  const monster = (a: Action) => cardOf(state, handCard(me, actionCard(a)));
  const add = (a: Action, id: string) => {
    bonus.set(keyOf(a), RULE_BONUS);
    byRule.push({ id, effect: "favored", action: a });
  };
  const against = (a: Action, id: string, size: number) => {
    bonus.set(keyOf(a), size);
    byRule.push({ id, effect: "against", action: a });
  };

  // Rule 2: a held card isn't paid for rage, nor for an invasion while another card can pay.
  // `rageHoldLoose` (Paul, Dec 6, from the disagreement mining): while your rage is under 2, a
  // held card can go to rage.
  const invades = actions.filter((a) => a.type === "invade");
  const rageFree = rageHoldLoose && me.rage < 2;
  for (const a of actions) {
    const id = actionCard(a);
    if (!id || !held.has(id)) continue;
    if (a.type === "gainRage" && !rageFree) kill(a, "play rule 2");
    if (
      a.type === "invade" &&
      invades.some((b) => !held.has(actionCard(b) ?? ""))
    )
      kill(a, "play rule 2");
  }
  // Rules 1 and 2: stacking, when a card wants the stack size or the card is held for its ability;
  // with `stackEveryTurn` (Nov 18), every turn, except in a GAM deck.
  const wanted = (stackEveryTurn && !gam) || stackWanted(state, me);
  for (const a of actions)
    if (a.type === "playMonster" && (wanted || held.has(a.cardInstanceId)))
      add(a, "play rule 1");
  // Rule 3, new form (Nov 19): no pass while a monster card can go to rage or be stacked, but for
  // one card a rank up, kept (its rage and invasion cost left out) unless the rage likely stops
  // the opponent's counter next turn.
  if (rageOrStack) {
    const up = oneRankUp(state, me, held);
    const upRage = actions.find(
      (a) => a.type === "gainRage" && a.cardInstanceId === up?.instanceId,
    );
    const keep =
      up !== undefined &&
      !(upRage !== undefined && rageOrStack.rageStopsCounter(upRage));
    if (keep) {
      if (upRage) kill(upRage, "play rule 3");
      for (const a of invades)
        if (
          actionCard(a) === up.instanceId &&
          invades.some(
            (b) =>
              actionCard(b) !== up.instanceId && !held.has(actionCard(b) ?? ""),
          )
        )
          kill(a, "play rule 3");
    }
    const usable = actions.some(
      (a) =>
        a.type === "playMonster" ||
        (a.type === "gainRage" &&
          monster(a)?.type === "Monster" &&
          !held.has(a.cardInstanceId) &&
          !(keep && a.cardInstanceId === up?.instanceId)),
    );
    if (usable)
      for (const a of actions) if (a.type === "pass") kill(a, "play rule 3");
  } else if (
    actions.some(
      (a) =>
        a.type === "gainRage" &&
        monster(a)?.type === "Monster" &&
        !held.has(a.cardInstanceId),
    )
  )
    for (const a of actions) if (a.type === "pass") kill(a, "play rule 3");
  // Rule 3, stack first (Paul, Dec 14, R-85 #665, `stackFirst`): stacking gives a rage too
  // (8.5.1.1), as a rage discard does (8.4.1), and keeps the card's rank and abilities in play. So a
  // monster card that can be played on top of your monster now isn't discarded for rage, even when
  // that rage stops the opponent's counter (the stack gives the same rage). With `stackFirstGam`
  // off, a GAM deck still feeds its discard pile until it holds GAM's 8 monster cards (the KG
  // guide's early rage); on (Paul's rule as written), a GAM deck stacks first from turn 1.
  if (stackFirst)
    for (const a of stackFirstRage(
      state,
      actions,
      player,
      gam && !stackFirstGam,
      stackFirstSameName,
    ))
      kill(a, "play rule 3");
  // Rule 4: a counter-only strategy is held while the counter isn't made, even with the others
  // still playable (a prune); when it is made, playing it is preferred (a prior: early on, the
  // search may still build the board first). #189: while the turn's invasion is still
  // legal, it waits for it (the invasion can crush the cards that make the counter), and the
  // prior goes to the invasion instead.
  const invasions = actions.filter(
    (a) => a.type === "invade" || a.type === "invadeFromDeck",
  );
  for (const a of actions) {
    if (a.type !== "activateStrategy" || !counterOnly(monster(a))) continue;
    if (!counterMadeWith(state, a, player)) kill(a, "play rule 4");
    else if (invasions.length === 0) add(a, "play rule 4");
    else {
      kill(a, "play rule 4");
      for (const i of invasions) add(i, "play rule 4");
    }
  }
  // Rule 5: same-column cards in the opponent's monster column (the next one if a copy holds it).
  const oppAt = opponent.monsterPosition;
  if (oppAt !== null)
    for (const a of actions) {
      if (a.type !== "playBattle" || !columnCard(monster(a))) continue;
      const number = monster(a)?.deckCardNumber;
      const inColumn = (zone: ZoneNumber, at: ZoneNumber) =>
        sameColumn({ player, zone }, { player: opponent.id, zone: at });
      const copyThere = Object.entries(me.zones).some(
        ([z, stacks]) =>
          inColumn(Number(z) as ZoneNumber, oppAt) &&
          stacks.some(
            (s) => cardOf(state, topOf(s))?.deckCardNumber === number,
          ),
      );
      const target = (copyThere ? Math.min(8, oppAt + 1) : oppAt) as ZoneNumber;
      const plays = actions.filter(
        (b) => b.type === "playBattle" && monster(b)?.deckCardNumber === number,
      ) as Extract<Action, { type: "playBattle" }>[];
      if (
        plays.some((b) => inColumn(b.zone, target)) &&
        !inColumn(a.zone, target)
      )
        kill(a, "play rule 5");
    }
  // Rule 6: zone-boosted cards go in their zone, a prior that never steers away from an open
  // zone 8 (#176). #189: a card with a plain stat boost (`statBoostZones`) is pruned
  // outside its zones while your zone 8 isn't exposed and a play in one is legal.
  const exposed = zone8Exposed(state, me, opponent);
  for (const a of actions) {
    if (a.type !== "playBattle") continue;
    const card = monster(a);
    const stat = statBoostZones(card);
    if (!exposed && stat.length > 0 && !stat.includes(a.zone)) {
      const boostedPlay = actions.some(
        (b) =>
          b.type === "playBattle" &&
          b.cardInstanceId === a.cardInstanceId &&
          stat.includes(b.zone),
      );
      if (boostedPlay) kill(a, "play rule 6");
      continue;
    }
    const zones = boostedZones(card);
    if (zones.length === 0 || !zones.includes(a.zone)) continue;
    if (exposed && a.zone !== 8) continue;
    add(a, "play rule 6");
  }
  // Rule 8 (R-89 #672, `heatRayHold`): a strategy that only clears the opponent's battle cards from
  // your monster's column (Heat Ray ESD01-016) is leaned against while this turn's invasion can't
  // win: the path it opens is blocked again by one battle card in their zone 8 next turn.
  if (heatRayHold && !invasionCanWinNow(state, me))
    for (const a of actions)
      if (a.type === "activateStrategy" && columnClearer(monster(a)))
        against(a, "play rule 8", HEAT_RAY_PENALTY);
  if (placeByJob)
    placeByJobs(
      state,
      actions,
      me,
      opponent,
      monster,
      (a) => add(a, "play rule 9"),
      (a) => against(a, "play rule 9", -RULE_BONUS),
    );
  return verdict();
}
