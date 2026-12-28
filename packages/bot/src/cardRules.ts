import { getCardAbilities, getCardTraits } from "@gojisim/cards";
import { actionKey } from "./actionKey";
import { cardRuleRemovals } from "./registry/run";
import { type GroupOptions, SWITCH_DEFAULTS } from "./switches/settings";
import {
  type Action,
  advanceToDecision,
  counterPowerOf,
  fuelsBoardCard,
  type CardInstance,
  applyAction,
  type GameState,
  getRank,
  type PlayerId,
  sameColumn,
  type ZoneNumber,
  behind,
  hasFlag,
} from "@gojisim/engine";
import { getLegalActions } from "./legal";
import {
  boostedZones,
  columnCard,
  counterMadeWith,
  counterOnly,
  counters,
  heldCards,
} from "./rules";
import { isSpaceGDeck } from "./spacegDeck";
import type { TraceSink } from "./trace";
import type { Decklist } from "./types";
import { rulesNameOf, rulesNameOfId } from "./rulesName";

/**
 * Card-play rules for Medium and Hard (Nov 12), on with `cardRules` (from Medium up) or
 * with the play rules (`rules`, Hard). Like the rules, they act at the search root and on
 * blunders, judged on the first determinization, and read card data, never card names.
 *
 * 1. #255: a monster card that loses the game with no card in your strategy zones (Godzilla (1995)
 *    EBP03-013: "if there are no cards in your strategy zones, you lose") is played only when,
 *    once played, you have a strategy card in play or can play one this turn.
 * 2. #246: in your zone 8 (Nov 12: or zone 6 or 7, when the invasion can then reach it) with
 *    the opponent's zone 8 occupied, when a play this turn can clear it and leave an invasion
 *    that wins, clear it first: no invading into the blocker (it spends the turn's invasion,
 *    8.6.2) and no passing; and inside that play, the answers that clear it (the blocker as the
 *    target, the option that destroys it). From zone 7 that's King Ghidorah's line: Godzilla vs.
 *    King Ghidorah EBP02-071 at awakening 6 destroys a rank 6 or lower blocker, then the invasion.
 * 3. #258: a card that works in the same column as the opponent's monster (Mecha-King Ghidorah
 *    EBP02-068: no invading, +3000) goes in that column when it can; otherwise in zone 1 or 2 (the
 *    columns the opponent's monster walks through, zones 4 to 7). An empty zone over stacking on
 *    your own card, and never the zone straight ahead of your own monster (its next advance).
 *    #289: never on top of your own column card in that column while zone 1 or 2 has room; and a
 *    card that stops the opponent's monster invading counts as rule 7's zone 8 block.
 * 4. #259: a card that plays itself from the discard pile (King Ghidorah (1998) EBP03-063) comes
 *    back whenever there's an empty zone (its optional play is answered yes), into an empty zone;
 *    and a destroy of the opponent's cards leaves their recurring cards for last (they come back),
 *    taking a card that stays gone when it can.
 * 5. #254: a counter-only strategy (Godzilla vs. Destoroyah EBP01-062: +10,000 total counter power)
 *    is played only when it's needed: not while the counter is already made without it (7.4.3),
 *    and not when even with it (and the others in hand) the counter isn't made.
 * 6. #248: a slow counter deck (`SLOW_DECK_MONSTERS` or fewer monster cards in its main deck: the
 *    Tangler the bot played in a tester's reports has 4) doesn't invade unless the invasion wins the game now: it hasn't the
 *    threat to live in the high zones, and an invasion ends its turn in reach of a push.
 * 7. #265: with your zone 8 open and the opponent's monster in reach of it (zone 6 or beyond),
 *    when some plays this turn put a battle card in your zone 8, take one: those plays stay even
 *    where another rule holds them (#265: the held monster cards whose rage discards make
 *    Godzilla Against Mechagodzilla playable), and every other move waits (passing too), but an
 *    invasion that wins now.
 *    #305: the counter comes first. With the counter made, nothing is forced; with a way to
 *    make it this turn (rule 9's plays), those plays are the ones taken instead of the block. A
 *    counter sends their monster back (7.4.3), so it beats the block, and the block can cost it
 *    (a King over your own Godzilla (2023) in zone 8: 17,000 vs 27,000, where zone 1 made 27,000).
 * 8. #272: a battle card whose ability works only in some zones (Godzilla, King of the Monsters
 *    EBP01-075: protected in zones 1-5) is played in one of them when it can be (play rule 6
 *    only leans that way, as a prior). Blocking an open zone 8 (rule 7) still comes first.
 * 9. #274: with the opponent's monster in reach of your zone 8 and the counter not made yet, the
 *    plays that start a way to make it this turn (rage discards count: Godzilla, King of the
 *    Monsters EBP01-075 gains +3000 counter power per rage) are freed from the holds of
 *    play rule 2. Unlike rule 7 it forces nothing: the search still picks, and the card rules'
 *    placements stand.
 * 10. #275: a play that advances the opponent's monster (Godzilla Landing EBP01-030) is made only
 *    when, after it, you can still make the counter this turn or have your zone 8 blocked (or can
 *    block it): pushing their monster toward zone 8 otherwise hands them the invasion win.
 * 11. Nov 12: against an opponent who can legally run Godzilla vs. King Ghidorah
 *    EBP02-071 (a green deck) and whose monster can reach zone 7 (zone 5 or beyond), a zone 8
 *    blocker of rank 6 or lower doesn't count (its awakening 6 destroys it), for rules 7, 9 and
 *    10: it takes rank 7 or higher.
 * 12. #130: an Evolution's pick (12.6.2) of a card no stronger than the one it stacks
 *    on (counter power not higher: Battra (Larva) onto Battra (Larva)) is left out while a stronger
 *    one or "done" is there.
 * 13. #131: a battle card whose [enter] needs Awakening N (Super-X ESD02-009: zone 4)
 *    waits while your monster is short of N and an invasion this turn takes it there: invade
 *    first, then play it (combos.md #7, the Cadmium Barrage order).
 * 14. #263 (Nov 12): no rage discards on turns 1-2 unless the rage is needed (it's on a
 *    way to the counter or to a zone 8 block); passing is freed from play rule 3 then. #497
 *    (`spacegEarlyRage`): not for a SpaceG list, which rages from turn 1. #534
 *    (`noPlanEarlyRage`): nor for a deck the bot has no plan for (the search sets it).
 * 15. #264 (Nov 12): play into your monster cards' abilities. A monster card whose ability
 *    fires on reaching a zone (Godzilla (1954) EBP01-004: on advancing into zone 8, destroy all
 *    battle cards) isn't stacked on a turn your monster can't reach that zone (its invasion, then
 *    the end-phase advance), unless the stack is needed now (it's on a way to the counter) or it's
 *    the only play besides passing.
 * 16. #290 (Nov 13): a mode that does something. At a "choose one" (10.5.2.2.1), a mode
 *    that changes nothing (King Ghidorah (1991) EBP02-049's destroy with no rank 5 or lower battle
 *    card to hit) isn't picked while another mode does something.
 * 17. #288 (Nov 13): a [revenge] card (Dorat EBP02-058) goes where it gets destroyed:
 *    ahead of your own monster, whose advance crushes it (11.3), an empty zone first, never zone 8,
 *    and (Nov 13) the nearest two zones ahead first, a tester's "landmine"; it isn't paid for
 *    an invasion while another card can pay (discarded, it never pays off);
 *    and nothing goes on top of your own [revenge] card while another zone is open (but a column
 *    card, which rule 3 places: Mecha-King Ghidorah in the opponent monster's column, #289).
 *    #339: a [revenge] card goes in zone 8 only when an invasion this turn takes your
 *    own monster there (it's crushed there and its revenge fires).
 * 18. #290 (Nov 13): at a "choose one", a mode that makes the opponent
 *    discard beats one that only mills your own deck (King Ghidorah (1991) EBP02-049: the hand
 *    discard, "9 times out of 10"), unless only the mill lets this turn's Mecha-King Ghidorah
 *    EBP02-068 play or counter happen (its discarded King Ghidorah cards lower Mecha-King's rank).
 * 19. #310 (Nov 14): a strategy whose only abilities are statuses on a monster
 *    (continuous flags, 10.8) isn't activated while every one of them is already in force on that
 *    monster: a second Entangling Fear EBP04-081 ("your monster card cannot advance nor invade")
 *    adds nothing ("never any reason to play a second Entangling Fear"). Any deck.
 * 20. #324, #327 (Nov 14): wherever the opponent's monster is (a counter
 *    sends it back from any zone) and rule 7 not involved, a way to make the counter this turn
 *    (rule 9's plays, from any zone) is taken as rule 7 takes it: every other move waits
 *    (passing too), but an invasion that wins now. With the counter made, a play after which it
 *    isn't made any more is left out. Any deck.
 * 21. #304 (Nov 14): no battle card into your own monster's next two zones (its
 *    advance or invasion crushes it there, 11.3) while that card has a legal play into an empty
 *    zone off the path; [revenge] cards excepted (rule 17 wants them crushed), and not while your
 *    monster can neither advance nor invade. Any deck.
 * 24. #325, #327, #329 ("Orange" is King Ghidorah (1998) EBP03-063): a card that
 *    plays itself back from the discard pile (rule 4) is the one to discard. Paying for an
 *    invasion, or discarding down (5.7.2), the others are left out while it can go. Any deck.
 * 23. #345, #342: no battle card on top of your own battle card while that card has a
 *    legal play into an empty zone off your own monster's next two zones; a card with its own play
 *    on top (`onTop`, Godzilla Jr. EBP03-051) and a column card (rule 3) excepted. Any deck.
 *    23b. #345: with no such empty zone, but a legal play over your own token, a play
 *    over your own battle card is left out (the token goes, not the card). Same exceptions.
 * 30. #386 (Nov 15): at a choice in the resolution of a strategy whose effects only destroy
 *    the opponent's battle cards (Godzilla vs. Megaguirus EBP01-064: one rank 4 or lower card, or
 *    with 4+ of your own battle cards a zone and its neighbours), each answer is played out with
 *    your best answers to the choices after it; one that destroys fewer of their cards than the
 *    best isn't picked: the mode, then the zone. Any deck.
 * 22. #336 (Nov 14): a strategy whose effects only destroy the opponent's battle cards
 *    (Godzilla vs. Megaguirus EBP01-064) isn't activated when no way of answering its choices
 *    destroys one (no legal target). A plan's rescue still overrides it (the Wrangler's dig). Any
 *    deck.
 * 25. #337: with your monster in zone 6, 7 or 8, no battle card into the zone behind
 *    it (5, 4 or 3), where a counter moves it back and crushes the card (5.15.1.1, 11.3), while
 *    that card has a legal play into an empty zone off your monster's path and not behind it;
 *    [revenge] cards excepted, as in rule 21. Any deck.
 * 26. #328: with your top monster's [invading] ability active (its count of cards
 *    under it met, Thousand-Year Dragon King Ghidorah EBP03-029) and an invasion legal, no monster
 *    card without an [invading] ability on top of it; but a play that wins now or makes the
 *    counter. Any deck.
 * 27. #353: discarding from your hand (5.7.1, 5.7.2), a strategy card isn't the one to go
 *    while a battle card you can't play this turn or next is offered (its rank above the zone of
 *    the opponent's monster plus 2, 8.2.1). Any deck.
 * 28. #326: discarding from your hand (5.7.1, 5.7.2), your only copy of a lower-rank
 *    monster card (the next one up after a counter) isn't the one to go while a higher-rank
 *    monster card or a spare copy of a monster card can go; rule 24's recurring card first. Any
 *    deck.
 * 29. #314 (the Tangler deck's signature): a Tangler deck (Godzilla (2002) EBP03-014 and
 *    EBP03-015 in its monster deck, Entangling Fear EBP04-081 in its main deck) doesn't invade
 *    before its own turn 4 unless the invasion wins the game this turn.
 *    22b. #378: the same for every strategy without a continuous ability: one isn't
 *    activated when no way of answering its choices changes anything on the board, the rage, the
 *    discard pile or the decks and hands (beyond the card itself). The exception: with 2+
 *    copies of it in hand, a spare may still go as the turn's hand-cycling play. Any deck.
 *    22 and 22b, narrowed (`targetFuel`, Paul, Dec 10): neither rules out a strategy that one of
 *    your cards on the board uses from your strategy zones (`fuelsBoardCard`, read from the card
 *    data: EBP04-043 places a strategy card with [invade-2] under itself at your counter phase).
 * 33. #419 (Wrangler group 1, Nov 19): Godzilla Landing EBP01-030 isn't activated while the
 *    opponent's monster is already in zone 8, where its push can't move it. Any deck.
 * 34. #364, #380 (a preference, in the search, not here): a Landing after which this turn's
 *    counter is made is favored (`landingIntoCounter`). Any deck.
 * 36. #533 (`finalCounter`): with their monster deck empty and the counter not made, a way to it
 *    this turn wins the game (1.2.1.2): up to 9 plays and invasions are looked at, and the first
 *    play of the way found is taken before rule 7's block and rules 9 and 20's ways. Any deck.
 * 35. #501 (Paul, Nov 19; a preference, in the search, not here): a removal card is spent only
 *    on a target worth its price (`removalPrice`). Target score: the counter power it destroys
 *    where it sits, +5,000 for a card in their zone 8 while your monster is in zone 6 or beyond
 *    (it blocks your invasion win), x0.5 for a card
 *    that comes back from the discard pile (rule 4). Below the price it's argued against, unless
 *    it wins this turn or stops a loss (their monster in reach of your zone 8 and the counter
 *    made by it). Start: the Heat Ray family at 5,000. Any deck.
 */

type Json = Record<string, unknown>;

/** Rules 33 and 34 (#419, #364, #380). */
const GODZILLA_LANDING = "EBP01-030";

/** Godzilla Landing activations among `actions`, for `me` at their own play timing. */
function landings(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  if (state.pendingChoice || state.turnPlayer !== me) return [];
  const player = state.players.find((p) => p.id === me);
  if (!player) return [];
  return actions.filter((a) => {
    if (a.type !== "activateStrategy") return false;
    const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
    return state.cards[c?.cardId ?? -1]?.deckCardNumber === GODZILLA_LANDING;
  });
}

/** Rule 33 (#419): Landings at a monster already in zone 8. */
function landingAtZone8(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const opponent = state.players.find((p) => p.id !== me);
  if ((opponent?.monsterPosition ?? 0) < 8) return [];
  return landings(state, actions, me);
}

/**
 * Rule 34 (#364, #380): the Landings after which (their choices answered the first way) the
 * counter is made, or one battle card play away.
 */
export function landingIntoCounter(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const opponent = state.players.find((p) => p.id !== me);
  if ((opponent?.monsterPosition ?? 0) >= 8) return [];
  return landings(state, actions, me).filter((a) => {
    let s: GameState;
    try {
      s = advanceToDecision(applyAction(state, a));
      for (let i = 0; i < 10 && s.pendingChoice?.player === me; i++) {
        const first = getLegalActions(s, me).find((x) => x.type === "choose");
        if (!first) break;
        s = advanceToDecision(applyAction(s, first));
      }
    } catch {
      return false;
    }
    return (
      counters(s, me) ||
      (s.turnPlayer === me &&
        !s.pendingChoice &&
        counterPlays(s, getLegalActions(s, me), me).size > 0)
    );
  });
}

/**
 * #503a (`pushCounterOnly`): whether a card is a push strategy: placed in a strategy zone, it moves
 * the opponent's monster (an advance, 5.13.1, as Godzilla Landing EBP01-030, or a vertical move, as
 * The Slithering Disaster EBP04-078).
 */
export function isPushStrategy(deckCardNumber: string): boolean {
  return getCardAbilities(deckCardNumber).abilities.some((ability) => {
    const a = ability as unknown as Json;
    const trigger = a["trigger"] as Json | undefined;
    return (
      trigger?.["on"] === "placedInStrategyZone" &&
      nested(a["effects"]).some(
        (e) =>
          (e["effect"] === "advance" ||
            e["effect"] === "moveMonsterVertically") &&
          e["player"] === "opponent",
      )
    );
  });
}

/**
 * #503a (`pushCounterOnly`, an every-deck rule from the Wrangler, Monster X and Red Fest plans):
 * the push strategies you can play now, split by whether this turn's counter follows: after the
 * push (your choices answered the first way), the counter is made, or one way to it is left this
 * turn (rule 9's look, `counterPlays`). With their monster in zone 8 a push can't move it: none.
 */
export function pushesIntoCounter(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): { into: Action[]; idle: Action[] } {
  const none = { into: [], idle: [] };
  if (state.pendingChoice || state.turnPlayer !== me) return none;
  const player = state.players.find((p) => p.id === me);
  const opponent = state.players.find((p) => p.id !== me);
  if (!player || (opponent?.monsterPosition ?? 0) >= 8) return none;
  const pushes = actions.filter((a) => {
    if (a.type !== "activateStrategy") return false;
    const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
    return isPushStrategy(state.cards[c?.cardId ?? -1]?.deckCardNumber ?? "");
  });
  const into: Action[] = [];
  const idle: Action[] = [];
  for (const a of pushes) {
    let made: boolean;
    try {
      let s = advanceToDecision(applyAction(state, a));
      for (let i = 0; i < 10 && s.pendingChoice?.player === me; i++) {
        const first = getLegalActions(s, me).find((x) => x.type === "choose");
        if (!first) break;
        s = advanceToDecision(applyAction(s, first));
      }
      made =
        counters(s, me) ||
        (s.turnPlayer === me &&
          !s.pendingChoice &&
          counterPlays(s, getLegalActions(s, me), me, true).size > 0);
    } catch {
      made = false;
    }
    (made ? into : idle).push(a);
  }
  return { into, idle };
}

/** Every object nested anywhere in a value. */
function nested(value: unknown, out: Json[] = []): Json[] {
  if (Array.isArray(value)) for (const v of value) nested(v, out);
  else if (value && typeof value === "object") {
    out.push(value as Json);
    for (const v of Object.values(value)) nested(v, out);
  }
  return out;
}

/** Whether a card has an ability that loses the game for its player while their strategy zones are empty. */
export function losesWithoutStrategy(deckCardNumber: string): boolean {
  return getCardAbilities(deckCardNumber).abilities.some((ability) => {
    const parts = nested(ability);
    const loses = parts.some(
      (p) => p["effect"] === "loseGame" && p["player"] === "you",
    );
    const emptyStrategy = parts.some((p) => {
      const count = p["count"] as Json | undefined;
      return (
        count?.["owner"] === "you" &&
        count["area"] === "strategy" &&
        p["op"] === "=" &&
        p["value"] === 0
      );
    });
    return loses && emptyStrategy;
  });
}

/** Rule 1: after playing it, a strategy card is in play or can be played this turn. */
function strategyCovered(state: GameState, me: PlayerId): boolean {
  const player = state.players.find((p) => p.id === me);
  if (player?.strategyZones.some((zone) => zone.length > 0)) return true;
  return getLegalActions(state, me).some((a) => a.type === "activateStrategy");
}

/** Its own [enter] choices taken (the first option each), up to the next decision that isn't one. */
function settleOwnChoices(state: GameState, me: PlayerId): GameState {
  let s = state;
  for (let i = 0; i < 20 && s.pendingChoice?.player === me; i++) {
    const first = getLegalActions(s, me).find((a) => a.type !== "concede");
    if (!first) break;
    s = advanceToDecision(applyAction(s, first));
  }
  return s;
}

/** The search budget for rule 2's look at a play's own choices (states visited). */
const CLEAR_BUDGET = 200;

const zone8Empty = (state: GameState, me: PlayerId) =>
  (state.players.find((p) => p.id !== me)?.zones[8].length ?? 1) === 0;

/**
 * Whether the opponent's zone 8 is empty or one of `actions` (not an invasion) can empty it this
 * turn, by rule 2's look (the Red Fest plan's early-invasion exception, #292 queue).
 */
export function canClearZone8(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): boolean {
  return (
    zone8Empty(state, me) ||
    actions.some(
      (a) =>
        a.type !== "invade" &&
        a.type !== "pass" &&
        a.type !== "concede" &&
        clearsZone8(state, a, me),
    )
  );
}

/**
 * Rule 2: whether `action` can leave the opponent's zone 8 empty with the invasion still to come
 * this turn: its own choices tried every way (a small search, `CLEAR_BUDGET` states), as the
 * bot would answer them.
 */
function clearsZone8(state: GameState, action: Action, me: PlayerId): boolean {
  let budget = CLEAR_BUDGET;
  const reaches = (s: GameState): boolean => {
    if (budget-- <= 0) return false;
    if (s.result) return s.result.winner === me;
    const choice = s.pendingChoice;
    if (choice?.player === me)
      return getLegalActions(s, me)
        .filter((a) => a.type === "choose")
        .some((a) => reaches(advanceToDecision(applyAction(s, a))));
    if (choice) return false;
    if (s.turnPlayer !== me || !zone8Empty(s, me)) return false;
    // An invasion that wins now (5.13.1.1.2): from zone 8 any; from 6 or 7, one that reaches it.
    return getLegalActions(s, me).some(
      (a) => a.type === "invade" && winsNow(s, a, me),
    );
  };
  try {
    return reaches(advanceToDecision(applyAction(state, action)));
  } catch {
    return false;
  }
}

/**
 * Rule 2's verdict: the invasions and the pass, while another play clears the blocker first; at
 * one of the bot's own choices on the way, the answers that can't clear it while one can.
 */
function invadeIntoBlocker(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  if (
    state.turnPlayer !== me ||
    (player?.monsterPosition ?? 0) < 6 ||
    zone8Empty(state, me) ||
    state.turnFlags.invasionUsed
  )
    return [];
  if (state.pendingChoice) {
    if (state.pendingChoice.player !== me) return [];
    const answers = actions.filter((a) => a.type === "choose");
    const clearing = new Set(answers.filter((a) => clearsZone8(state, a, me)));
    return clearing.size > 0 ? answers.filter((a) => !clearing.has(a)) : [];
  }
  if (!actions.some((a) => a.type === "invade")) return [];
  const clearing = actions.some(
    (a) =>
      a.type !== "invade" &&
      a.type !== "pass" &&
      a.type !== "concede" &&
      clearsZone8(state, a, me),
  );
  return clearing
    ? actions.filter((a) => a.type === "invade" || a.type === "pass")
    : [];
}

/**
 * Rule 3: plays of same-column cards away from the best zones there are: the opponent's monster
 * column, else zone 1 or 2; empty before stacked; never straight ahead of the own monster.
 */
function columnPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  const opponent = state.players.find((p) => p.id !== me);
  if (!player || !opponent || state.pendingChoice) return [];
  const oppAt = opponent.monsterPosition;
  const ahead =
    player.monsterPosition === null ? null : player.monsterPosition + 1;
  const dead: Action[] = [];
  const cardOf = (id: string) => {
    const c = player.hand.find((h) => h.instanceId === id);
    return c ? state.cards[c.cardId] : undefined;
  };
  const byCard = new Map<string, Extract<Action, { type: "playBattle" }>[]>();
  for (const a of actions)
    if (a.type === "playBattle" && columnCard(cardOf(a.cardInstanceId)))
      byCard.set(a.cardInstanceId, [
        ...(byCard.get(a.cardInstanceId) ?? []),
        a,
      ]);
  for (const plays of byCard.values()) {
    const empty = (z: ZoneNumber) => player.zones[z].length === 0;
    const inColumn = (z: ZoneNumber) =>
      oppAt !== null &&
      sameColumn({ player: me, zone: z }, { player: opponent.id, zone: oppAt });
    // #289: covering your own column card there gains nothing (the new one does the same).
    const ownColumnCard = (z: ZoneNumber) =>
      player.zones[z].some((stack) =>
        columnCard(state.cards[stack[stack.length - 1]?.cardId ?? -1]),
      );
    const tiers: ((z: ZoneNumber) => boolean)[] = [
      (z) => inColumn(z) && empty(z),
      (z) => inColumn(z) && !ownColumnCard(z),
      (z) => (z === 1 || z === 2) && empty(z),
      (z) => z === 1 || z === 2,
    ];
    const safe = plays.filter((a) => a.zone !== ahead);
    const best = tiers
      .map((tier) => safe.filter((a) => tier(a.zone)))
      .find((t) => t.length > 0);
    if (!best) continue;
    for (const a of plays) if (!best.includes(a)) dead.push(a);
  }
  return dead;
}

/** Rule 17: how many zones ahead of your monster count as near, for a [revenge] card. */
const LANDMINE_REACH = 2;

/** Rule 17: whether a card has [revenge] (it pays off when it's destroyed from the field). */
export function hasRevenge(deckCardNumber: string): boolean {
  return getCardAbilities(deckCardNumber).abilities.some(
    (ability) =>
      ability.kind === "keyword" &&
      (ability as unknown as Json)["keyword"] !== undefined &&
      ((ability as unknown as Json)["keyword"] as Json)["name"] === "revenge",
  );
}

/**
 * Rule 17: plays that waste a [revenge] card. It goes where it gets destroyed: ahead of your own
 * monster (its advance crushes it, 11.3), an empty zone first, never zone 8. And no card goes on
 * top of your own [revenge] card while another zone is open (covered, it never pays off).
 */
function revengePlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  /** `revengeStep` (#339): zone 8 only when your own monster steps on it this turn. */
  step = true,
  /**
   * `revengeGreenBlock` (Dec 25): Cretaceous King Ghidorah (1998) may block an empty zone 8
   * (5.13.1.1.1) against a green deck whose monster is in zone 5 or higher.
   */
  greenBlock = false,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  if (!player || state.pendingChoice || player.monsterPosition === null)
    return [];
  const at = player.monsterPosition;
  const dataOf = (id: string) => {
    const c = player.hand.find((h) => h.instanceId === id);
    return c ? state.cards[c.cardId] : undefined;
  };
  const empty = (z: ZoneNumber) => player.zones[z].length === 0;
  // `revengeGreenBlock`: their monster is green and in zone 5+, so an empty zone 8 is worth a
  // Cretaceous King Ghidorah (1998) as a blocker (Paul's games, Dec 23).
  const opponent = state.players.find((p) => p.id !== me);
  const theirTop = opponent?.invadingMonsterZone.at(-1);
  const greenRace =
    greenBlock &&
    (opponent?.monsterPosition ?? 0) >= 5 &&
    (state.cards[theirTop?.cardId ?? -1]?.colors.includes("Green") ?? false);
  const blocks8 = (a: Extract<Action, { type: "playBattle" }>) =>
    greenRace &&
    a.zone === 8 &&
    !a.onTop &&
    empty(8) &&
    dataOf(a.cardInstanceId)?.deckCardNumber === GREEN_BLOCKER;
  const coversRevenge = (z: ZoneNumber) =>
    player.zones[z].some((stack) =>
      hasRevenge(
        state.cards[stack[stack.length - 1]?.cardId ?? -1]?.deckCardNumber ??
          "",
      ),
    );
  const dead: Action[] = [];
  // A tester: "every Dorat is sacred": paid for an invasion it's discarded, never destroyed, so it
  // isn't the payment while another card can pay.
  const invades = actions.filter((a) => a.type === "invade");
  const revengePays = invades.filter(
    (a) =>
      a.type === "invade" &&
      hasRevenge(dataOf(a.cardInstanceId)?.deckCardNumber ?? ""),
  );
  if (revengePays.length > 0 && revengePays.length < invades.length)
    dead.push(...revengePays);
  // #339: an invasion this turn takes your monster into zone 8 (its icon covers the distance).
  const stepsOnZone8 = invades.some(
    (a) =>
      a.type === "invade" &&
      at + (dataOf(a.cardInstanceId)?.invadeZones ?? 1) >= 8,
  );
  const byCard = new Map<string, Extract<Action, { type: "playBattle" }>[]>();
  for (const a of actions)
    if (a.type === "playBattle")
      byCard.set(a.cardInstanceId, [
        ...(byCard.get(a.cardInstanceId) ?? []),
        a,
      ]);
  for (const plays of byCard.values()) {
    const first = plays[0];
    const data = first ? dataOf(first.cardInstanceId) : undefined;
    // A column card's zone is rule 3's call (its column outweighs the card it covers).
    if (columnCard(data)) continue;
    const revenge = hasRevenge(data?.deckCardNumber ?? "");
    const ahead = (z: ZoneNumber) => z > at && z < 8;
    // A tester's "landmine": the nearest zones ahead first, so it's crushed soon.
    const near = (z: ZoneNumber) => ahead(z) && z <= at + LANDMINE_REACH;
    const tiers: ((z: ZoneNumber) => boolean)[] = revenge
      ? [
          (z) => near(z) && empty(z),
          (z) => ahead(z) && empty(z),
          (z) => ahead(z) && !coversRevenge(z),
        ]
      : [(z) => !coversRevenge(z)];
    const best = tiers
      .map((tier) => plays.filter((a) => tier(a.zone)))
      .find((t) => t.length > 0);
    // #339: a [revenge] card goes in zone 8 only when your own monster steps on it this
    // turn (an invasion that reaches zone 8 crushes it there, 11.3, and its revenge fires).
    if (step && revenge && !stepsOnZone8)
      for (const a of plays)
        if (a.zone === 8 && !blocks8(a) && !dead.includes(a)) dead.push(a);
    if (!best) continue;
    for (const a of plays)
      if (!best.includes(a) && !blocks8(a) && !dead.includes(a)) dead.push(a);
  }
  return dead;
}

/** `revengeGreenBlock`: the [revenge] card that may block zone 8 against a green deck. */
const GREEN_BLOCKER = "EBP03-059";

/** Rule 4: whether a card has an ability that plays itself from the discard pile. */
export function recursFromDiscard(deckCardNumber: string): boolean {
  return getCardAbilities(deckCardNumber).abilities.some((ability) => {
    const a = ability as unknown as Json;
    const where = a["activeIn"];
    return (
      Array.isArray(where) &&
      where.includes("discard") &&
      nested(a).some(
        (p) =>
          p["effect"] === "play" &&
          p["from"] === "discard" &&
          (p["filter"] as Json | undefined)?.["this"] === true,
      )
    );
  });
}

/** The card the resolving ability belongs to, or `undefined`. */
const sourceOf = (state: GameState) =>
  state.resolution
    ? state.cards[state.resolution.standby.sourceCardId]
    : undefined;

/** Rule 4: the answers that keep a recurring card in the discard or stack it, and the destroys that waste a pick on one. */
function recurringPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const choice = state.pendingChoice;
  const player = state.players.find((p) => p.id === me);
  const opponent = state.players.find((p) => p.id !== me);
  if (!player || !opponent) return [];
  if (!choice) {
    // From the hand too: a recurring card into an empty zone when one is open.
    const recurringPlay = (
      a: Action,
    ): a is Extract<Action, { type: "playBattle" }> => {
      if (a.type !== "playBattle") return false;
      const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
      const data = c ? state.cards[c.cardId] : undefined;
      return !!data && recursFromDiscard(data.deckCardNumber);
    };
    const plays = actions.filter(recurringPlay);
    const intoEmpty = (a: Extract<Action, { type: "playBattle" }>) =>
      player.zones[a.zone].length === 0;
    return plays.some(intoEmpty) ? plays.filter((a) => !intoEmpty(a)) : [];
  }
  if (choice.player !== me) return [];
  const answers = actions.filter(
    (a): a is Extract<Action, { type: "choose" }> => a.type === "choose",
  );
  const emptyZones = ([1, 2, 3, 4, 5, 6, 7, 8] as ZoneNumber[]).filter(
    (z) => z !== player.monsterPosition && player.zones[z].length === 0,
  );
  const source = sourceOf(state);
  const recurring = !!source && recursFromDiscard(source.deckCardNumber);
  // Its optional play from the discard pile: yes while there's an empty zone.
  if (choice.kind === "confirm" && recurring && emptyZones.length > 0)
    return answers.filter((a) => a.optionId === "no");
  // Where it goes: an empty zone when there is one.
  if (choice.kind === "zone" && recurring && emptyZones.length > 0) {
    const empty = answers.filter((a) =>
      emptyZones.some((z) => a.optionId === `${me}:${z}`),
    );
    return empty.length > 0 ? answers.filter((a) => !empty.includes(a)) : [];
  }
  // A destroy among the opponent's cards: a recurring one only when nothing else is destroyed.
  if (choice.kind === "target") {
    const card = (id: string) => {
      for (const stacks of Object.values(opponent.zones))
        for (const stack of stacks)
          for (const c of stack)
            if (c.instanceId === id) return state.cards[c.cardId];
      return undefined;
    };
    // A destroyed card leaves the opponent's zones (its discard-pile copy gets a new instance id).
    const destroys = (a: Action) => {
      if (a.type !== "choose") return false;
      try {
        const after = advanceToDecision(applyAction(state, a));
        const theirs = after.players.find((p) => p.id === opponent.id);
        return !Object.values(theirs?.zones ?? {}).some((stacks) =>
          stacks.some((stack) =>
            stack.some((c) => c.instanceId === a.optionId),
          ),
        );
      } catch {
        return false;
      }
    };
    const targets = answers.filter((a) => card(a.optionId));
    const wasted = targets.filter((a) => {
      const c = card(a.optionId);
      return !!c && recursFromDiscard(c.deckCardNumber) && destroys(a);
    });
    const better = targets.some((a) => !wasted.includes(a) && destroys(a));
    return better ? wasted : [];
  }
  return [];
}

/** Rule 5: whether the counter is made after `action` (its own further choices not taken). */
function madeAfter(state: GameState, action: Action, me: PlayerId): boolean {
  try {
    return counterMadeWith(state, action, me);
  } catch {
    return false;
  }
}

/**
 * Rule 5: counter-only strategy plays that aren't needed, or not enough: from the hand, or an
 * answer that activates one (Destoroyah Perfect Form EBP01-060's [enter], from the discard pile).
 */
function spentCounters(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  if (state.turnPlayer !== me) return [];
  const player = state.players.find((p) => p.id === me);
  if (!player) return [];
  const inStrategy = (s: GameState, cardId: number) =>
    s.players
      .find((p) => p.id === me)
      ?.strategyZones.some((z) => z.some((x) => x.card.cardId === cardId)) ??
    false;
  let plays: Action[];
  if (state.pendingChoice) {
    if (state.pendingChoice.player !== me) return [];
    const options = new Map(
      state.pendingChoice.options.map((o) => [o.id, o.cardId]),
    );
    plays = actions.filter((a) => {
      if (a.type !== "choose") return false;
      const cardId = options.get(a.optionId);
      if (cardId === null || cardId === undefined) return false;
      if (!counterOnly(state.cards[cardId])) return false;
      // An answer that puts it in a strategy zone activates it.
      try {
        return (
          !inStrategy(state, cardId) &&
          inStrategy(advanceToDecision(applyAction(state, a)), cardId)
        );
      } catch {
        return false;
      }
    });
  } else
    plays = actions.filter((a) => {
      if (a.type !== "activateStrategy") return false;
      const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
      return counterOnly(c ? state.cards[c.cardId] : undefined);
    });
  if (plays.length === 0) return [];
  // Already made without it: keep it.
  if (counters(state, me)) return plays;
  return plays.filter((a) => !madeAfter(state, a, me));
}

/** Rule 6: at most this many monster cards in the main deck makes a slow counter deck (Nov 12). */
export const SLOW_DECK_MONSTERS = 4;

/** Rule 6: whether a decklist is a slow counter deck. */
export function slowCounterDeck(deck: Decklist | undefined): boolean {
  return (
    !!deck &&
    deck.mainDeck.filter((c) => c.type === "Monster").length <=
      SLOW_DECK_MONSTERS
  );
}

/** Rule 29: a Tangler deck's signature, its monster deck's Godzilla (2002) and Entangling Fear. */
export function tanglerDeck(deck: Decklist | undefined): boolean {
  if (!deck) return false;
  const monsters = new Set(deck.monsterDeck.map((c) => c.deckCardNumber));
  return (
    monsters.has("EBP03-014") &&
    monsters.has("EBP03-015") &&
    deck.mainDeck.some((c) => c.deckCardNumber === "EBP04-081")
  );
}

/** Rule 29: a Tangler deck stays back through its own turn 3. */
const TANGLER_FIRST_INVASION_TURN = 4;

/**
 * Rule 6: a slow counter deck's invasions that don't win now; rule 29 (`tangler`), a Tangler
 * deck's before its own turn 4.
 */
function slowInvasions(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  own: Decklist | undefined,
  tangler = false,
): Action[] {
  // The player's own turn count: 1 on their first turn (the turns alternate).
  const ownTurn = Math.floor((state.turn + 1) / 2);
  const holds = tangler
    ? tanglerDeck(own) && ownTurn < TANGLER_FIRST_INVASION_TURN
    : slowCounterDeck(own);
  if (state.pendingChoice || !holds) return [];
  return actions.filter((a) => {
    if (a.type !== "invade" && a.type !== "invadeFromDeck") return false;
    try {
      return advanceToDecision(applyAction(state, a)).result?.winner !== me;
    } catch {
      return true;
    }
  });
}

/** Whether `action` wins the game now. */
export function winsNow(
  state: GameState,
  action: Action,
  me: PlayerId,
): boolean {
  if (action.type === "concede") return false;
  try {
    return advanceToDecision(applyAction(state, action)).result?.winner === me;
  } catch {
    return false;
  }
}

/**
 * The removal sets from `cardRulesDead` where a registered rule that outranks rule 7
 * (`outranksRule7`, #448) removed moves: rules 7 and 9 free nothing there either.
 */
const RULE7_STOOD_DOWN = new WeakSet<Set<Action>>();

/**
 * Rules 7 and 9: the plays freed from the play rules' holds: a block's (rule 7), else the counter's
 * (rule 9) that the card rules themselves don't leave out.
 */
export function rescuedPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  own?: Decklist,
  options: CardRulesOptions = {},
  stacked: ReadonlySet<Action> = new Set(),
): Set<Action> {
  const dead = cardRulesDead(state, actions, me, own, options);
  if (RULE7_STOOD_DOWN.has(dead)) return new Set();
  const blocks = forcedPlays(state, actions, me, options);
  if (blocks.size > 0) {
    // As in `cardRulesDead`: the ways the card rules leave standing, or all of them.
    const kept = [...blocks].filter((a) => !dead.has(a));
    return new Set(kept.length > 0 ? kept : blocks);
  }
  // R-85 (#665): rule 9 doesn't free a rage discard that play rule 3's stack first removed (`stacked`):
  // the same card stacked gives the same rage, so the counter is made either way. Rule 7's block
  // above does free it: feeding GAM's discard pile to block zone 8 needs the discard itself (#265).
  const freed = new Set(
    [...counterPlays(state, actions, me)].filter(
      (a) => !dead.has(a) && !stacked.has(a),
    ),
  );
  // Rule 14: with the early rage discards held, passing is allowed (play rule 3 forbids it
  // while a monster card can go to rage).
  if (earlyRage(state, actions, me, own, options).length > 0)
    for (const a of actions) if (a.type === "pass") freed.add(a);
  return freed;
}

/** Rules 7 and 9's search budget (states visited) for a way to reach their goal this turn. */
const BLOCK_BUDGET = 400;
/** #528: each invasion's own look budget (a tester's line needed 8 to 228 states). */
const INVADE_BUDGET = 250;
/** Rule 7's search depth (own plays in a row). */
const BLOCK_DEPTH = 5;

/**
 * Rule 11 (Nov 12): the rank a zone 8 blocker needs to hold: 7 against an opponent who can
 * legally run Godzilla vs. King Ghidorah EBP02-071 (a green invading monster, public) and whose
 * monster is in zone 5 or beyond (its awakening 6 destroys a rank 6 or lower blocker); else any.
 */
function blockerRankNeeded(state: GameState, me: PlayerId): number {
  const opponent = state.players.find((p) => p.id !== me);
  const top = opponent?.invadingMonsterZone.at(-1);
  const card = top ? state.cards[top.cardId] : undefined;
  const green = card?.colors.includes("Green") ?? false;
  return green && (opponent?.monsterPosition ?? 0) >= 5 ? 7 : 0;
}

const blocked = (
  state: GameState,
  me: PlayerId,
  /** #801: the rank the blocker needs; card rule 11's by default. */
  need = blockerRankNeeded(state, me),
) => {
  // #289: the opponent's monster can't invade at all (Mecha-King Ghidorah EBP02-068 in its column).
  const top = state.players
    .find((p) => p.id !== me)
    ?.invadingMonsterZone.at(-1);
  if (top && hasFlag(state, top, "cannotInvade")) return true;
  return (
    state.players
      .find((p) => p.id === me)
      ?.zones[8].some((stack) => {
        const top = stack[stack.length - 1];
        if (!top || state.cards[top.cardId]?.type !== "Battle") return false;
        return need === 0 || (getRank(state, top) ?? 0) >= need;
      }) ?? false
  );
};

/**
 * Rule 7: the plays that start a way to put a battle card in your open zone 8 this turn, while the
 * opponent's monster is in reach of it. Empty when there's no threat or no way.
 */
export function blockingPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  { counterFirst = true, blockAnyRank = true }: CardRulesOptions = {},
): Set<Action> {
  const opponent = state.players.find((p) => p.id !== me);
  if (
    state.pendingChoice ||
    state.turnPlayer !== me ||
    blocked(state, me) ||
    (opponent?.monsterPosition ?? 1) < 6 ||
    // #305: the counter made sends their monster back (7.4.3), so there's no invasion to block.
    (counterFirst && counters(state, me))
  )
    return new Set();
  const ways = playsReaching(state, actions, me, (s) => blocked(s, me));
  // #801 (`blockAnyRank`): card rule 11's rank 7 blocker out of reach, a lower one still beats an
  // open zone 8 while their invasion next turn can win (5.13.1.1.2); it falls only to a Godzilla
  // vs. King Ghidorah EBP02-071 they may not have.
  if (
    ways.size === 0 &&
    blockAnyRank !== false &&
    blockerRankNeeded(state, me) > 0 &&
    invasionWinsNextTurn(state, me)
  )
    return playsReaching(state, actions, me, (s) => blocked(s, me, 0));
  return ways;
}

/**
 * `rule7Lethal` (Paul, Dec 6): whether the opponent's invasion next turn can win the game (5.13.1.1.2)
 * if your zone 8 stays open. They invade once a turn (8.6.2), as many zones as the paid card's
 * icon, and an invasion step out of zone 8 wins; an advance by an effect first (not an invasion,
 * so it can't win itself) can bring the monster one zone closer. Read from every card they may
 * still have (hand, deck, monster deck and board, the bot's guess for the hidden ones), so a
 * possible threat counts. The tester records (Dec 6): left open with their monster at 6, never
 * lost to it next turn (0 of 46); at 7-8, lost 5 of 6.
 */
export function invasionWinsNextTurn(state: GameState, me: PlayerId): boolean {
  const opponent = state.players.find((p) => p.id !== me);
  const at = opponent?.monsterPosition;
  if (!opponent || at === null || at === undefined) return false;
  const pool = [
    ...opponent.hand,
    ...opponent.deck,
    ...opponent.monsterDeck,
    ...Object.values(opponent.zones).flat(2),
    ...opponent.invadingMonsterZone,
  ];
  let icon = 0;
  let push = 0;
  for (const c of pool) {
    const data = state.cards[c.cardId];
    if (!data) continue;
    if (opponent.hand.includes(c) || opponent.deck.includes(c))
      icon = Math.max(icon, data.invadeZones ?? 0);
    if (push === 0 && pushesOwnMonster(data.deckCardNumber, at)) push = 1;
  }
  // From zone 8 any paid card wins; the invasion's own steps start where the push leaves it.
  return at + push + Math.max(icon, 1) >= 9;
}

/**
 * R-86 (#669, `kgCounterHold`): monster cards whose rank IV clears the field: Thousand-Year Dragon
 * King Ghidorah EBP03-029.
 */
const FIELD_CLEARERS = new Set(["EBP03-029"]);

/**
 * R-86 (#669, `kgCounterHold`): whether the opponent may have a monster card in `FIELD_CLEARERS`
 * (their monster deck, board or monster, the bot's guess for the hidden ones).
 */
export function clearsField(state: GameState, me: PlayerId): boolean {
  const opponent = state.players.find((p) => p.id !== me);
  if (!opponent) return false;
  return [
    ...opponent.monsterDeck,
    ...opponent.hand,
    ...opponent.deck,
    ...opponent.invadingMonsterZone,
  ].some((c) =>
    FIELD_CLEARERS.has(state.cards[c.cardId]?.deckCardNumber ?? ""),
  );
}

/** `rule7Lethal`: a card whose effect advances its own player's monster past `at` (5.13.1). */
function pushesOwnMonster(deckCardNumber: string, at: number): boolean {
  const found = (node: unknown): boolean => {
    if (Array.isArray(node)) return node.some(found);
    if (!node || typeof node !== "object") return false;
    const n = node as Record<string, unknown>;
    if (
      n["effect"] === "advance" &&
      (n["player"] ?? "you") === "you" &&
      (typeof n["toZone"] !== "number" || n["toZone"] > at)
    )
      return true;
    return Object.values(n).some(found);
  };
  return found(getCardAbilities(deckCardNumber).abilities);
}

/**
 * `rule7Rage` (#621, R-79): whether rule 7 leaves a rage discard alone: of a spare monster card,
 * one play rule 2 doesn't keep in hand (`heldCards`), or of a card one of rule 7's forced
 * invasions would pay with anyway (raging with it instead of paying with it).
 */
function spareRage(
  state: GameState,
  me: PlayerId,
  forced: ReadonlySet<Action>,
): (a: Extract<Action, { type: "gainRage" }>) => boolean {
  const player = state.players.find((p) => p.id === me);
  const held = player ? heldCards(state, player) : new Set<string>();
  const paid = new Set(
    [...forced].flatMap((a) => (a.type === "invade" ? [a.cardInstanceId] : [])),
  );
  return (a) => !held.has(a.cardInstanceId) || paid.has(a.cardInstanceId);
}

/**
 * Rule 7 (#305): the plays taken while the opponent's monster is in reach of your open zone 8: a
 * way to make the counter this turn (rule 9's), else a way to block.
 */
/**
 * R-116 (#798, `kgCounterTake`): the last turn `kgCounterHold` holds the counter back. #669's
 * report was on turn 4 (early counter power there lets them choose their timing); #798's on turn 8,
 * where passing gave up a counter one Dorat would have made.
 */
const KG_HOLD_LAST_TURN = 5;

export function forcedPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  options: CardRulesOptions,
): Set<Action> {
  // Rule 36 (#533, `finalCounter`): with their monster deck empty, this turn's counter wins the
  // game (1.2.1.2): a longer way to it is looked for first, and its first play is taken.
  if (options.finalCounter !== false) {
    const final = finalCounterPlays(
      state,
      actions,
      me,
      options.counterGainOrder !== false,
    );
    if (final.size > 0) return final;
  }
  // `rule7Lethal` (Paul, Dec 6): the block is forced only when their invasion next turn can win.
  const blocks =
    options.rule7Lethal !== false && !invasionWinsNextTurn(state, me)
      ? new Set<Action>()
      : blockingPlays(state, actions, me, options);
  // #528 (`counterInvadeFirst`): an invasion is a step toward the counter too, so "invade, then
  // the King into the zone it opens" is a way, not only plays from the board as it is.
  const invade = options.counterInvadeFirst !== false;
  // #782 (R-107, `counterPlainFirst`): a way of plays alone comes first; an invasion is a step only
  // when there's none. Looked for together, the plays' shared budget went to invasion branches
  // while each invasion had its own, so a no-gain invasion could be the only way found.
  // #807 (`counterWayMemory`): a way found earlier this turn is followed while it still holds;
  // each newly found one is remembered whole.
  const memory = options.counterWayMemory !== false;
  const found = (anyZone: boolean, paths: Map<Action, string[]>) => {
    // #829 (R-123, `counterShortFirst`): a way of two plays is looked for first, with a budget of
    // its own. The deep look goes depth first on one budget, so the first moves in the list (a
    // strategy card's choices, tried every way) could use it all before a two-play way came up.
    if (options.counterShortFirst !== false) {
      // Invasions are steps in it too only when `counterPlainFirst` is off (#782).
      const short = counterPlays(
        state,
        actions,
        me,
        anyZone,
        invade && options.counterPlainFirst === false,
        paths,
        true,
        options.counterGainOrder !== false,
      );
      if (short.size > 0) return short;
    }
    if (invade && options.counterPlainFirst !== false) {
      const plain = counterPlays(state, actions, me, anyZone, false, paths);
      if (plain.size > 0) return plain;
    }
    return counterPlays(state, actions, me, anyZone, invade, paths);
  };
  const ways = (anyZone: boolean) => {
    if (memory && !counters(state, me)) {
      const next = rememberedCounterSteps(state, actions, me);
      if (next.size > 0) return next;
    }
    const paths = new Map<Action, string[]>();
    const firsts = found(anyZone, paths);
    if (memory && firsts.size > 0)
      rememberWays(
        state,
        me,
        new Map([...paths].filter(([a]) => firsts.has(a))),
      );
    return firsts;
  };
  // Rule 20: without a block to make, a way to the counter is taken all the same.
  // R-86 (#669, `kgCounterHold`): not against a deck whose rank IV clears the field, unless their
  // invasion next turn can win; there, counter power built early is theirs to time (Ian, Dec 15).
  if (blocks.size === 0)
    return options.counterAlways === false ||
      (options.kgCounterHold !== false &&
        // R-116 (#798, `kgCounterTake`): the hold is for the early game; from turn 6 on, a way to
        // the counter is taken again (Rusty, Dec 23: a Dorat that made the counter on turn 8).
        !(options.kgCounterTake !== false && state.turn > KG_HOLD_LAST_TURN) &&
        clearsField(state, me) &&
        !invasionWinsNextTurn(state, me))
      ? blocks
      : ways(true);
  if (options.counterFirst === false) return blocks;
  const counter = ways(false);
  return counter.size > 0 ? counter : blocks;
}

/** Rule 36 (#533): the final counter's look: plays (invasions too) in a row, and its budget. */
const FINAL_DEPTH = 9;
const FINAL_BUDGET = 8000;

/**
 * Rule 36 (#533): with the opponent's monster deck empty and the counter not made, the first play
 * of a way to it this turn (it wins the game, 1.2.1.2), looked for further than rules 7 and 9 do:
 * up to 9 of your own plays and invasions, the same move (card and zone) tried once per position.
 * A tester's line: two Landings, two rage discards, an invasion, Godzilla (2004)'s push, two Kings
 * and GAM. Empty when there's none within the budget.
 */
/** Rule 36: the move (type, card, zone) a play makes, so copies of a card count once. */
function finalMove(s: GameState, a: Action, me: PlayerId): string {
  const p = s.players.find((x) => x.id === me);
  const c =
    "cardInstanceId" in a
      ? p?.hand.find((h) => h.instanceId === a.cardInstanceId)
      : undefined;
  const n = c ? s.cards[c.cardId]?.deckCardNumber : "";
  const where = "zone" in a ? a.zone : "";
  return `${a.type}:${n}:${where}`;
}

/** Rule 36: one look per position (the root asks through several rules), by move. */
const finalCache = new WeakMap<GameState, Map<string, Set<string>>>();

export function finalCounterPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  /** #833 (`counterGainOrder`): the shortest ways first, first plays by the power they leave. */
  gainOrder = false,
): Set<Action> {
  let byPlayer = finalCache.get(state);
  const key = `${me}:${gainOrder}`;
  let moves = byPlayer?.get(key);
  if (!moves) {
    moves = new Set(
      // Every legal move, not the caller's list (some callers pass only the moves left).
      [
        ...finalCounterLook(state, getLegalActions(state, me), me, gainOrder),
      ].map((a) => finalMove(state, a, me)),
    );
    if (!byPlayer) finalCache.set(state, (byPlayer = new Map()));
    byPlayer.set(key, moves);
  }
  const found = moves;
  return new Set(actions.filter((a) => found.has(finalMove(state, a, me))));
}

function finalCounterLook(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  gainOrder = false,
): Set<Action> {
  const opponent = state.players.find((p) => p.id !== me);
  if (
    !opponent ||
    opponent.monsterDeck.length > 0 ||
    state.pendingChoice ||
    state.turnPlayer !== me ||
    counters(state, me)
  )
    return new Set();
  let budget = FINAL_BUDGET;
  const mover = (s: GameState, a: Action) => finalMove(s, a, me);
  const steps = (s: GameState, legal: readonly Action[]) => {
    const seen = new Set<string>();
    return legal.filter((a) => {
      if (!playable(a) && a.type !== "invade") return false;
      const k = mover(s, a);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  const reaches = (s: GameState | null, depth: number): boolean => {
    if (!s || budget-- <= 0) return false;
    if (s.result) return s.result.winner === me;
    const choice = s.pendingChoice;
    if (choice?.player === me) {
      const seen = new Set<string>();
      return getLegalActions(s, me)
        .filter((a) => {
          if (a.type !== "choose") return false;
          const id = choice.options.find((o) => o.id === a.optionId)?.cardId;
          const k =
            id === null || id === undefined
              ? a.optionId
              : `c${s.cards[id]?.deckCardNumber}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .some((a) => reaches(step(s, a), depth));
    }
    if (choice || s.turnPlayer !== me) return false;
    if (counters(s, me)) return true;
    if (depth === 0) return false;
    return steps(s, getLegalActions(s, me)).some((a) =>
      reaches(step(s, a), depth - 1),
    );
  };
  const found = new Set<Action>();
  // #833 (`counterGainOrder`): the shortest ways first (one play, two, … up to the depth), every
  // first play of that length, tried by the counter power it leaves. Before, the first move in the
  // list that reached the counter at all was taken, a step that could bury a card for nothing.
  if (gainOrder) {
    const roots = byGain(state, steps(state, actions), me);
    for (let depth = 1; depth <= FINAL_DEPTH && found.size === 0; depth++)
      for (const a of roots)
        if (reaches(step(state, a), depth - 1))
          for (const b of actions)
            if (mover(state, b) === mover(state, a)) found.add(b);
    return found;
  }
  for (const a of steps(state, actions))
    if (reaches(step(state, a), FINAL_DEPTH - 1)) {
      // The same move with another copy of the card is the same way.
      for (const b of actions)
        if (mover(state, b) === mover(state, a)) found.add(b);
      break;
    }
  return found;
}

/** Rule 20: with the counter made, the plays after which it isn't made any more. */
function droppedCounters(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  if (state.pendingChoice || state.turnPlayer !== me || !counters(state, me))
    return [];
  return actions.filter((a) => {
    if (
      a.type !== "playBattle" &&
      a.type !== "activateStrategy" &&
      a.type !== "playMonster" &&
      a.type !== "gainRage"
    )
      return false;
    try {
      const after = advanceToDecision(applyAction(state, a));
      // A pick of the bot's own still to come: judged by the plays that answer it, not here.
      if (after.pendingChoice?.player === me) return false;
      return !after.result && !counters(after, me);
    } catch {
      return false;
    }
  });
}

/**
 * Rule 9: the plays that start a way to make the counter this turn, while it isn't made, with the
 * opponent's monster in reach of your zone 8 (rule 20: `anyZone`, wherever it is).
 */
export function counterPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  anyZone = false,
  /** #528 (`counterInvadeFirst`): an invasion counts as a step toward the counter too. */
  invade = false,
  /** #807: each found first play's whole way. */
  ways?: Map<Action, string[]>,
  /** #829 (`counterShortFirst`): only ways of up to two plays, with their own budget. */
  short = false,
  /** #833 (`counterGainOrder`): first plays tried by the counter power they leave, most first. */
  gainOrder = false,
): Set<Action> {
  const opponent = state.players.find((p) => p.id !== me);
  if (
    state.pendingChoice ||
    state.turnPlayer !== me ||
    (!anyZone && (opponent?.monsterPosition ?? 1) < 6) ||
    counters(state, me)
  )
    return new Set();
  return playsReaching(
    state,
    actions,
    me,
    (s) => counters(s, me),
    invade,
    ways,
    short ? SHORT_DEPTH : BLOCK_DEPTH,
    gainOrder,
  );
}

/**
 * #833 (`counterGainOrder`): `actions` with the plays ordered by the counter power `me` has after
 * each (one engine step each), most first; a play that can't be made goes last. The order of
 * equal ones is the list's.
 */
function byGain(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const power = (a: Action) => {
    const after = step(state, a);
    const p = after?.players.find((x) => x.id === me);
    return p && after ? counterPowerOf(after, p) : Number.NEGATIVE_INFINITY;
  };
  return actions
    .map((a, i) => ({ a, i, p: power(a) }))
    .sort((x, y) => y.p - x.p || x.i - y.i)
    .map((x) => x.a);
}

/** #829 (`counterShortFirst`): the short look's depth (plays); its budget is `BLOCK_BUDGET`, its own. */
const SHORT_DEPTH = 2;

const playable = (a: Action) =>
  a.type === "gainRage" ||
  a.type === "playBattle" ||
  a.type === "activateStrategy" ||
  a.type === "playMonster";
const step = (s: GameState, a: Action) => {
  try {
    return advanceToDecision(applyAction(s, a));
  } catch {
    return null;
  }
};

/** Rules 7 and 9: the first plays of the short sequences of own plays that reach `goal` this turn. */
function playsReaching(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  goal: (s: GameState) => boolean,
  /** #528: invasions are steps too (the invasion that opens a zone, then the play there). */
  invade = false,
  /** #807: each found first play's whole way (`actionKey`s), the first play included. */
  ways?: Map<Action, string[]>,
  /** How many plays a way may have (#829's short look: 2). */
  depth = BLOCK_DEPTH,
  /** #833 (`counterGainOrder`): the first plays by the counter power they leave, most first. */
  gainOrder = false,
): Set<Action> {
  const found = new Set<Action>();
  const trail: string[] = [];
  const reaches = reacher(me, goal, invade, BLOCK_BUDGET, trail);
  const firsts = actions.filter(playable);
  for (const a of gainOrder ? byGain(state, firsts, me) : firsts)
    if (reaches(step(state, a), depth - 1)) {
      found.add(a);
      ways?.set(a, [actionKey(state, a), ...trail]);
    }
  // #528: each invasion gets a budget of its own (its search picks branch widely), and one more
  // step, since the invasion itself is one; the plays' look stays as it was without them.
  if (invade)
    for (const a of actions)
      if (
        a.type === "invade" &&
        reacher(
          me,
          goal,
          true,
          INVADE_BUDGET,
          trail,
        )(step(state, a), BLOCK_DEPTH)
      ) {
        found.add(a);
        ways?.set(a, [actionKey(state, a), ...trail]);
      }
  return found;
}

/**
 * #510: whether this turn's counter can still be made from `state` (the bot's own answer
 * pending, or its main phase) with a short sequence of own plays, the same look as rules 7 and 9.
 */
export function counterReachable(state: GameState, me: PlayerId): boolean {
  return reacher(me, (s) => counters(s, me))(state, BLOCK_DEPTH - 1);
}

/** Rules 7 and 9's look, with its own budget: whether `goal` is reached within `depth` plays. */
function reacher(
  me: PlayerId,
  goal: (s: GameState) => boolean,
  invade = false,
  budgetOf = BLOCK_BUDGET,
  /**
   * #807: filled with the moves of the way found (the bot's answers included), as `actionKey`s
   * (the same on every guess of the hidden cards); reset per call.
   */
  trail?: string[],
) {
  let budget = budgetOf;
  const took = (s: GameState, a: Action) => (
    trail?.unshift(actionKey(s, a)),
    true
  );
  // The bot's own answers are tried every way (an overload's keep, 11.5; a target), within the
  // budget, like rule 2's look; a play counts one step of the depth.
  const reaches = (s: GameState | null, depth: number): boolean => {
    if (!s || budget-- <= 0 || s.result) return false;
    const choice = s.pendingChoice;
    if (choice?.player === me)
      return getLegalActions(s, me)
        .filter((a) => a.type === "choose")
        .some((a) => reaches(step(s, a), depth) && took(s, a));
    if (choice || s.turnPlayer !== me) return false;
    if (goal(s)) return true;
    if (depth === 0) return false;
    return getLegalActions(s, me)
      .filter((a) => playable(a) || (invade && a.type === "invade"))
      .some((a) => reaches(step(s, a), depth - 1) && took(s, a));
  };
  return (s: GameState | null, depth: number) => {
    trail?.splice(0);
    return reaches(s, depth);
  };
}

/**
 * #807 (`counterWayMemory`): the counter ways rule 7 found earlier this turn, each the whole list
 * of moves from where it was found, per player (both seats can share a process). Module state
 * like `RULE7_STOOD_DOWN`; it counts only at the decision a forced step of it leads to (`seen`), so
 * the same game started again plays the same, and every use re-plays the rest of the way on the
 * board as it is first, so a way that no longer reaches the counter is dropped.
 */
const rememberedWays = new Map<
  PlayerId,
  {
    turn: number;
    paths: string[][];
    /**
     * The decision it last answered, and the answer (`actionKey`s): the same decision asked again
     * (`rescuedPlays`) gets the same steps. Null where rule 7 looked fresh: it looks again.
     */
    at: string | null;
    answer: string[];
    /** What the bot sees after each step it forced: the only decisions the ways count at. */
    next: Set<string>;
  }
>();

/**
 * #807: the board as the bot sees it at `state`, by card (instance ids differ between guesses of
 * the hidden cards), so a remembered way counts only at the decisions its forced steps lead to:
 * never in another game.
 */
function seen(state: GameState, me: PlayerId): string {
  const ids = (cards: readonly CardInstance[]) => cards.map((c) => c.cardId);
  const sorted = (cards: readonly CardInstance[]) =>
    ids(cards).sort((a, b) => a - b);
  const choice = state.pendingChoice;
  return JSON.stringify([
    state.turn,
    state.turnPlayer,
    state.phase,
    state.currentStep,
    state.counterTotal,
    state.turnFlags,
    choice && [
      choice.player,
      choice.kind,
      choice.options.map((o) => [o.abilityId, o.cardId ?? o.id]),
    ],
    state.players.map((p) => [
      p.id,
      p.rage,
      p.monsterPosition,
      ids(p.invadingMonsterZone),
      Object.values(p.zones).map((stacks) => stacks.map(ids)),
      p.strategyZones.map((zone) => zone.map((placed) => placed.card.cardId)),
      sorted(p.discard),
      p.id === me ? sorted(p.hand) : p.hand.length,
      p.deck.length,
      p.monsterDeck.length,
    ]),
  ]);
}

/** #807: the legal move at `state` that `key` names (`actionKey`), if any. */
const moveFor = (state: GameState, actions: readonly Action[], key: string) =>
  actions.find((a) => actionKey(state, a) === key);

/** #807: what the bot sees after each of `steps`. */
const seenAfter = (state: GameState, me: PlayerId, steps: Iterable<Action>) =>
  new Set(
    [...steps].flatMap((a) => {
      const after = step(state, a);
      return after ? [seen(after, me)] : [];
    }),
  );

/** #807: remembers the ways rule 7's look found (each first play's whole way). */
function rememberWays(
  state: GameState,
  me: PlayerId,
  ways: ReadonlyMap<Action, string[]>,
): void {
  if (ways.size > 0)
    rememberedWays.set(me, {
      turn: state.turn,
      paths: [...ways.values()],
      at: null,
      answer: [],
      next: seenAfter(state, me, ways.keys()),
    });
}

/**
 * #807: the next move of a way remembered this turn whose rest still reaches the counter from
 * `state` (re-played first: a board that changed drops it). The remembered ways move on to the
 * rests that still hold.
 */
export function rememberedCounterSteps(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Set<Action> {
  const memory = rememberedWays.get(me);
  if (!memory || memory.turn !== state.turn) return new Set();
  const here = seen(state, me);
  if (here === memory.at)
    return new Set(
      memory.answer.flatMap((key) => {
        const move = moveFor(state, actions, key);
        return move ? [move] : [];
      }),
    );
  if (!memory.next.has(here)) return new Set();
  const found = new Set<Action>();
  const kept: string[][] = [];
  for (const path of memory.paths)
    // From 0: the same decision asked twice (`rescuedPlays`) gets the same step.
    for (let i = 0; i < path.length; i++) {
      const rest = path.slice(i);
      const legal = moveFor(state, actions, rest[0]!);
      if (!legal) continue;
      let s: GameState | null = state;
      for (const key of rest) {
        if (!s) break;
        const now: GameState = s;
        const move = moveFor(now, getLegalActions(now, me), key);
        s = move ? step(now, move) : null;
      }
      if (
        s &&
        s.turn === state.turn &&
        s.turnPlayer === me &&
        !s.pendingChoice &&
        counters(s, me)
      ) {
        found.add(legal);
        kept.push(rest);
        break;
      }
    }
  if (kept.length > 0)
    rememberedWays.set(me, {
      ...memory,
      paths: kept,
      at: here,
      answer: [...found].map((a) => actionKey(state, a)),
      next: seenAfter(state, me, found),
    });
  else rememberedWays.delete(me);
  return found;
}

/** #807: forgets the remembered ways (tests). */
export function forgetCounterWays(): void {
  rememberedWays.clear();
}

/** Rule 19: activations of strategies that would only add statuses already in force. */
function redundantStrategies(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  if (state.pendingChoice || state.turnPlayer !== me) return [];
  const player = state.players.find((p) => p.id === me);
  const opponent = state.players.find((p) => p.id !== me);
  if (!player || !opponent) return [];
  const monster = (owner: unknown) =>
    (owner === "you"
      ? player
      : owner === "opponent"
        ? opponent
        : undefined
    )?.invadingMonsterZone.at(-1);
  const inForce = (modifier: Json) => {
    const target = modifier["target"] as Json | undefined;
    const top = monster(target?.["owner"]);
    return (
      typeof modifier["flag"] === "string" &&
      target?.["area"] === "monster" &&
      top !== undefined &&
      hasFlag(state, top, modifier["flag"] as Parameters<typeof hasFlag>[2])
    );
  };
  return actions.filter((a) => {
    if (a.type !== "activateStrategy") return false;
    const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
    const card = c ? state.cards[c.cardId] : undefined;
    if (card?.type !== "Strategy") return false;
    const abilities = getCardAbilities(card.deckCardNumber)
      .abilities as unknown as Json[];
    return (
      abilities.length > 0 &&
      abilities.every((ability) => {
        const modifiers = (ability["modifiers"] as Json[] | undefined) ?? [];
        return (
          ability["kind"] === "continuous" &&
          modifiers.length > 0 &&
          modifiers.every(inForce)
        );
      })
    );
  });
}

/** Rule 21: your own monster's next zones, where its advance or invasion crushes a card (11.3). */
const OWN_PATH = 2;

/** Rule 21: battle card plays into your own monster's path while an empty zone off it is legal. */
function ownPathPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  /** Rule 25: the zone behind your monster in zone 6-8 (a counter moves it there) instead. */
  back = false,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  const top = player?.invadingMonsterZone.at(-1);
  if (!player || !top || state.pendingChoice || player.monsterPosition === null)
    return [];
  // A monster that can neither advance nor invade has no path; a counter still moves it back.
  if (
    !back &&
    hasFlag(state, top, "cannotAdvance") &&
    hasFlag(state, top, "cannotInvade")
  )
    return [];
  const at = player.monsterPosition;
  const behindAt = behind(at);
  if (back && behindAt === null) return [];
  const onPath = (zone: number) => zone > at && zone <= at + OWN_PATH;
  // Rule 25: the zone a counter moves your monster back to; rule 21: its next two zones.
  const unsafe = (zone: number) => (back ? zone === behindAt : onPath(zone));
  const byCard = new Map<string, Extract<Action, { type: "playBattle" }>[]>();
  for (const a of actions)
    if (a.type === "playBattle")
      byCard.set(a.cardInstanceId, [
        ...(byCard.get(a.cardInstanceId) ?? []),
        a,
      ]);
  const dead: Action[] = [];
  for (const [id, plays] of byCard) {
    const c = player.hand.find((h) => h.instanceId === id);
    const number = c ? state.cards[c.cardId]?.deckCardNumber : undefined;
    if (!number || hasRevenge(number)) continue;
    const safe = plays.some(
      (a) =>
        !onPath(a.zone) &&
        a.zone !== behindAt &&
        player.zones[a.zone].length === 0,
    );
    if (safe) for (const a of plays) if (unsafe(a.zone)) dead.push(a);
  }
  return dead;
}

/** Card rule 55: Godzilla Against Mechagodzilla's rage reset (10.5.4), by its ability id. */
const GAM_RESET = "EBP01-073#invades-rage";

/**
 * Card rule 55 (#828, R-122, `gamResetSkip`): Godzilla Against Mechagodzilla EBP01-073's reset of
 * the opponent's rage (10.5.4) costs a monster card from your discard pile. On your own turn it
 * only matters for this turn's counter (7.4.3: their rage is part of their threat, 3.4.5): their
 * rage resets at the start of their turn anyway (7.2.4), and a countered monster leaves. So while
 * your counter already lands with their rage counted (`counters`), the reset buys nothing and
 * "yes" is left out. When the counter needs it, or it's not your turn, it stays with the search
 * (#812). (A tester's game 0bdd2333 turn 16: 50,000 counter power against 47,000 threat with 5
 * rage, and the bot paid for the reset.)
 */
function gamResetPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const choice = state.pendingChoice;
  if (choice?.kind !== "confirm" || choice.player !== me) return [];
  if (state.turnPlayer !== me) return [];
  const yes = choice.options.find((o) => o.id === "yes");
  if (yes?.abilityId !== GAM_RESET) return [];
  if (!counters(state, me)) return [];
  return actions.filter(
    (a) =>
      a.type === "choose" && a.choiceId === choice.id && a.optionId === "yes",
  );
}

/** Card rule 54: the zones a Godzilla Landing push (5.13.1) adds to your monster's path. */
const LANDING_PUSH = 1;

/**
 * Card rule 54 (#790, R-114, `mirrorPushPath`): in the Wrangler mirror the opponent's Godzilla
 * Landing advances your monster on their turn too (5.13.1), so the zone right after rule 21's two
 * (`at + 3`) is crushed (11.3) before it does much: a battle card isn't played there while it can
 * go into an empty zone off that longer path. The mirror: their monster in play is all red
 * Godzilla, as a Wrangler's is. [revenge] cards are left alone, as in rule 21. (A tester's
 * Wrangler mirror, game 3e1f8ee5 turn 12: two Landings pushed the bot's monster from zone 6 to 8,
 * crushing its zone 8 card.)
 */
function pushPathPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  const opponent = state.players.find((p) => p.id !== me);
  const top = player?.invadingMonsterZone.at(-1);
  if (!player || !opponent || !top || state.pendingChoice) return [];
  if (player.monsterPosition === null) return [];
  const theirs = opponent.invadingMonsterZone;
  const mirror =
    theirs.length > 0 &&
    theirs.every((c) => {
      const card = state.cards[c.cardId];
      return (
        card !== undefined &&
        card.colors.includes("Red") &&
        getCardTraits(card).includes("Godzilla")
      );
    });
  if (!mirror) return [];
  const at = player.monsterPosition;
  const pushed = at + OWN_PATH + LANDING_PUSH;
  if (pushed > 8) return [];
  const behindAt = behind(at);
  const onPath = (zone: number) => zone > at && zone <= pushed;
  const byCard = new Map<string, Extract<Action, { type: "playBattle" }>[]>();
  for (const a of actions)
    if (a.type === "playBattle")
      byCard.set(a.cardInstanceId, [
        ...(byCard.get(a.cardInstanceId) ?? []),
        a,
      ]);
  const dead: Action[] = [];
  for (const [id, plays] of byCard) {
    const c = player.hand.find((h) => h.instanceId === id);
    const number = c ? state.cards[c.cardId]?.deckCardNumber : undefined;
    if (!number || hasRevenge(number)) continue;
    const safe = plays.some(
      (a) =>
        !onPath(a.zone) &&
        a.zone !== behindAt &&
        player.zones[a.zone].length === 0,
    );
    if (safe) for (const a of plays) if (a.zone === pushed) dead.push(a);
  }
  return dead;
}

/**
 * Card rule 53 (#784, R-108, `pathFarFirst`): when rule 21 leaves a battle card on your monster's
 * path (no empty zone off it), not the very next zone: the advance at this turn's end crushes a
 * card there (11.3) after one counter phase, while the zone after it lasts a turn longer and counts
 * for the same counter. Only while the same card can go into that farther path zone, empty. Cards
 * with [revenge] are left alone, as in rule 21. (A tester's Monster X game, Dec 22: Hedorah (2004)
 * into zone 6 with the monster in zone 5, crushed at once.)
 */
function nearPathPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  const top = player?.invadingMonsterZone.at(-1);
  if (!player || !top || state.pendingChoice || player.monsterPosition === null)
    return [];
  if (hasFlag(state, top, "cannotAdvance")) return [];
  const at = player.monsterPosition;
  const next = at + 1;
  if (next > 8) return [];
  const dead: Action[] = [];
  const byCard = new Map<string, Extract<Action, { type: "playBattle" }>[]>();
  for (const a of actions)
    if (a.type === "playBattle")
      byCard.set(a.cardInstanceId, [
        ...(byCard.get(a.cardInstanceId) ?? []),
        a,
      ]);
  for (const [id, plays] of byCard) {
    const c = player.hand.find((h) => h.instanceId === id);
    const number = c ? state.cards[c.cardId]?.deckCardNumber : undefined;
    if (!number || hasRevenge(number)) continue;
    // Rule 21's case: no empty zone off the path (and not the zone behind) for this card.
    const offPath = plays.some(
      (a) =>
        (a.zone < at || a.zone > at + OWN_PATH) &&
        player.zones[a.zone].length === 0,
    );
    if (offPath) continue;
    const farther = plays.some(
      (a) =>
        a.zone > next &&
        a.zone <= at + OWN_PATH &&
        player.zones[a.zone].length === 0,
    );
    if (farther) for (const a of plays) if (a.zone === next) dead.push(a);
  }
  return dead;
}

/** Rule 35 (#501): each removal card's price in counter power (the Heat Ray family first). */
export const REMOVAL_PRICE: Readonly<Record<string, number>> = {
  "ESD01-016": 5000,
  "EBP04-084": 5000,
  "EPR-005": 5000,
  "EBP03-072": 5000,
  "PR-014": 5000,
};
/**
 * Rule 35 (#501 step 2, `removalPriceMeasured`): the Heat Ray family's price measured from game
 * records (Nov 30: 2,524 spends in 2,945 games). Spends under 3,000 went with clearly worse
 * results, 10,000 and over with clearly better, and 5,000 to 9,999 sat below average for the bot,
 * so the measured price is 10,000, against the 5,000 estimate.
 */
export const REMOVAL_PRICE_MEASURED: Readonly<Record<string, number>> = {
  "ESD01-016": 10000,
  "EBP04-084": 10000,
  "EPR-005": 10000,
  "EBP03-072": 10000,
  "PR-014": 10000,
};
/**
 * Rule 35, `removalPriceGroup1` (#501 gap 4, group 1; Monarch, Dec 13): the removal cards that pick
 * a single target (Despair, Godzilla 2000: Millennium, Godzilla vs. Megaguirus), priced at 1,000:
 * a spend must remove something. Measured from 358 spends in the tester records: a spend that
 * removed nothing went with losing (42.3% against 49.7%); above that, 5,000 to 9,999 and 10,000
 * and over won alike. (Destroy All Monsters destroys only when the monster invades later, so it
 * scores nothing when activated; it's left out.)
 */
export const REMOVAL_PRICE_GROUP1: Readonly<Record<string, number>> = {
  "EBP02-018": 1000,
  "EBP02-038": 1000,
  "EBP01-064": 1000,
};
/**
 * Rule 35, `removalPriceGroup2` (#501 gap 4, group 2; Monarch, Dec 13): the removal cards with
 * several targets or modes (Godzilla vs. King Ghidorah, Together / The Two of the Beginning),
 * priced at 5,000. Measured from 237 spends in the tester records (236 of Godzilla vs. King
 * Ghidorah): spends under 5,000 won 48 to 53%, spends of 5,000 or more 68 to 71%, against 61.6%.
 * Together has 1 spend, so it takes the same price.
 */
export const REMOVAL_PRICE_GROUP2: Readonly<Record<string, number>> = {
  "EBP02-071": 5000,
  "EBP04-087": 5000,
};

/** Card rule 35's inputs, as the bot's settings set them. */
export interface RemovalOptions {
  prices: Readonly<Record<string, number>>;
  ifLeft: boolean;
  boost: boolean;
  rank: boolean;
  guard: boolean;
  cardValue: number;
}

/**
 * Card rule 35's inputs from the bot's settings (each switch at its default where unset), so
 * that the search and the Advisor's removal line (#478, `story.ts`) price a removal the same way:
 * the measured price table, then the group 1 and group 2 prices (#501 gap 4) over it, and the
 * rank, guard and card value parts.
 */
export function removalOptions(settings?: object): RemovalOptions {
  const set = settings as Readonly<Record<string, unknown>> | undefined;
  const value = (name: keyof typeof SWITCH_DEFAULTS) =>
    Number(set?.[name] ?? SWITCH_DEFAULTS[name]);
  const on = (name: keyof typeof SWITCH_DEFAULTS) => value(name) > 0;
  return {
    prices: {
      ...(on("removalPriceMeasured") ? REMOVAL_PRICE_MEASURED : REMOVAL_PRICE),
      ...(on("removalPriceGroup1") ? REMOVAL_PRICE_GROUP1 : {}),
      ...(on("removalPriceGroup2") ? REMOVAL_PRICE_GROUP2 : {}),
    },
    ifLeft: on("removalThreatIfLeft"),
    boost: on("removalBoost"),
    rank: on("removalRank"),
    guard: on("removalGuard"),
    cardValue: value("removalCardValue"),
  };
}
/** Rule 35: a target in their zone 8 blocks your invasion win (5.13.1.1.1). */
const BLOCKER_BONUS = 5000;
/**
 * Rule 35, `removalGuard` (#501 gap 2; the sheet's Target value input): a target that guards
 * something its owner needs, by making their counter or protecting their other cards.
 */
const GUARD_BONUS = 3000;

/**
 * `removalGuard`: whether a card's continuous abilities protect its owner's other cards from the
 * opponent's destroy (its data: `cannotBeDestroyedByOpponent` on other cards).
 */
export function protectsOthers(deckCardNumber: string): boolean {
  return getCardAbilities(deckCardNumber).abilities.some((ability) => {
    const a = ability as unknown as Json;
    if (a["kind"] !== "continuous") return false;
    return ((a["modifiers"] as Json[] | undefined) ?? []).some((m) => {
      const target = m["target"] as Json | undefined;
      return (
        m["flag"] === "cannotBeDestroyedByOpponent" && target?.["this"] !== true
      );
    });
  });
}
/** Rule 35: a target that comes back from the discard pile is worth half. */
const COMES_BACK = 0.5;
/** Rule 35: from this zone a monster reaches the other side's zone 8 (an invasion of 2). */
const LOSS_ZONE = 6;

/** Rule 35 (#501): a removal activation's target score, its price, and whether it's allowed anyway. */
export interface RemovalVerdict {
  action: Action;
  card: string;
  score: number;
  price: number;
  /** Wins this turn or stops a loss, whatever the score. */
  always: boolean;
  /** The names of the cards it destroys, for the Advisor's line (#501 step 3). */
  targets: string[];
  /** `removalThreatIfLeft`: the part of `score` that came from the targets' threat if left. */
  ifLeft?: number;
}

/** #501 (Paul, Nov 20): 1 rage is worth 5,000 counter power (the sheet's Target value!B8). */
const RAGE_VALUE = 5000;

/**
 * #501 (Paul, Nov 20, `removalThreatIfLeft`): what a target is worth if it's left, in counter
 * power, from what the bot can know in this (guessed) state: the opponent's hidden hand and deck
 * here are the determinization's guess, never their real order.
 * 1. Its next form: for a card with [evolution-N][trait], the highest counter power among the
 *    rank N or lower battle cards with that trait still in their hand or deck.
 * 2. What it turns on: a strategy card whose +total counter power needs a battle card with one of
 *    its traits (Godzilla vs. Destoroyah EBP01-062), in play or still to come, counted when the
 *    target is their only such battle card.
 * 3. The rage its effects take from you (not its [enter], which is spent): a lowering by N is
 *    N x 5,000, a reset to 0 your rage now x 5,000 (Godzilla Against Mechagodzilla).
 */
/**
 * `removalCardValue` (#501 gap 3): the cards a card's effects that come again (not [enter]) draw
 * its owner, net of their own discards (a draw-then-discard counts 0, Paul, Dec 11), plus the cards
 * they make the opponent discard (`yourHand`: the opponent's hand now, for a discard down to N).
 */
export function cardEffectsWorth(
  abilities: readonly unknown[],
  yourHand: number,
): number {
  let theirs = 0;
  let yours = 0;
  for (const ability of abilities) {
    const a = ability as Json;
    const trigger = a["trigger"] as Json | undefined;
    if (a["kind"] !== "triggered" || trigger?.["on"] === "enter") continue;
    let drawn = 0;
    let discarded = 0;
    for (const e of (a["effects"] as Json[] | undefined) ?? []) {
      const n = cardCount(e["count"]);
      if (e["effect"] === "draw" && e["player"] === "you") drawn += n;
      if (e["effect"] === "discard" && e["player"] === "you") discarded += n;
      if (e["effect"] === "discard" && e["player"] === "opponent") yours += n;
      if (e["effect"] === "discardDownTo" && e["player"] === "opponent")
        yours += Math.max(0, yourHand - Number(e["size"] ?? 99));
    }
    theirs += Math.max(0, drawn - discarded);
  }
  return theirs + yours;
}

/** A draw or discard effect's card count: a number, `{ exact }` or `{ upTo }`; otherwise 0. */
function cardCount(count: unknown): number {
  if (typeof count === "number") return count;
  const c = count as Json | undefined;
  return Number(c?.["exact"] ?? c?.["upTo"] ?? 0) || 0;
}

export function threatIfLeft(
  state: GameState,
  owner: PlayerId,
  target: CardInstance,
  me: PlayerId,
  /**
   * `removalCardValue` (#501 gap 3, Paul, Dec 11: 5,000, like a rage): each card its effects draw
   * them (net of their own discards) and each card they make you discard; 0 leaves them out.
   */
  cardValue = 0,
): number {
  const them = state.players.find((p) => p.id === owner);
  const mine = state.players.find((p) => p.id === me);
  const card = state.cards[target.cardId];
  if (!them || !mine || !card) return 0;
  const hidden = [...them.hand, ...them.deck]
    .map((c) => state.cards[c.cardId])
    .filter((c): c is NonNullable<typeof c> => c !== undefined);
  const traits = card.traits ?? [];
  let worth = 0;
  for (const ability of getCardAbilities(card.deckCardNumber).abilities) {
    const a = ability as unknown as Json;
    // 1. The next form.
    const keyword = a["keyword"] as Json | undefined;
    if (a["kind"] === "keyword" && keyword?.["name"] === "evolution") {
      const rank = Number(keyword["rank"] ?? 0);
      const trait = String(keyword["trait"] ?? "");
      const next = hidden
        .filter(
          (c) =>
            c.type === "Battle" &&
            (c.rank ?? 99) <= rank &&
            (c.traits ?? []).includes(trait),
        )
        .map((c) => Math.max(0, c.counterOrThreat ?? 0));
      if (next.length > 0) worth += Math.max(...next);
    }
    // 3. The rage it takes, from an effect that comes again (not [enter]).
    const trigger = a["trigger"] as Json | undefined;
    if (a["kind"] === "triggered" && trigger?.["on"] !== "enter")
      for (const e of (a["effects"] as Json[] | undefined) ?? []) {
        if (e["player"] !== "opponent") continue;
        if (e["effect"] === "rage" && Number(e["delta"]) < 0)
          worth += -Number(e["delta"]) * RAGE_VALUE;
        if (e["effect"] === "setRage" && Number(e["value"]) === 0)
          worth += (mine.rage ?? 0) * RAGE_VALUE;
      }
  }
  // 4. The cards its effects draw them (net of their own discards) and make you discard.
  worth +=
    cardEffectsWorth(
      getCardAbilities(card.deckCardNumber).abilities,
      mine.hand.length,
    ) * cardValue;
  // 2. What it turns on: only when no other battle card of theirs carries the trait.
  const sharing = (trait: string) =>
    Object.values(them.zones).some((stacks) =>
      stacks.some((stack) => {
        const top = stack.at(-1);
        const c = top ? state.cards[top.cardId] : undefined;
        return (
          top !== undefined &&
          top.instanceId !== target.instanceId &&
          c?.type === "Battle" &&
          (c.traits ?? []).includes(trait)
        );
      }),
    );
  const strategies = [
    ...hidden.filter((c) => c.type === "Strategy"),
    ...them.strategyZones
      .flat()
      .map((s) => state.cards[s.card.cardId])
      .filter((c): c is NonNullable<typeof c> => c !== undefined),
  ];
  for (const s of strategies)
    for (const ability of getCardAbilities(s.deckCardNumber).abilities) {
      const a = ability as unknown as Json;
      if (a["kind"] !== "continuous") continue;
      const count = (a["condition"] as Json | undefined)?.["count"] as
        Json | undefined;
      const needs = (count?.["traits"] as string[] | undefined) ?? [];
      if (count?.["area"] !== "zones" || needs.length === 0) continue;
      if (!needs.every((t) => traits.includes(t))) continue;
      if (needs.some((t) => sharing(t))) continue;
      for (const m of (a["modifiers"] as Json[] | undefined) ?? [])
        if (
          m["stat"] === "totalCounterPower" &&
          typeof m["amount"] === "number"
        )
          worth += m["amount"];
    }
  return worth;
}

/** Rule 35 (#501): the priced removal activations among `actions`, each with its target score. */
export function removalVerdicts(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  /** Each removal card's price (`REMOVAL_PRICE`, or `REMOVAL_PRICE_MEASURED`). */
  prices: Readonly<Record<string, number>> = REMOVAL_PRICE,
  /** `removalThreatIfLeft` (#501, Nov 20): a target scores the larger of now and if left. */
  ifLeft = false,
  /** `removalBoost` (#622): a target also scores the counter power it adds to their other cards. */
  boost = false,
  /**
   * `removalRank` (#501 gap 1, Paul's Nov 20 design): every target pick the card allows is scored
   * and the best counts, instead of the first option's.
   */
  rank = false,
  /** `removalGuard` (#501 gap 2): +3,000 for a target that guards something its owner needs. */
  guard = false,
  /** `removalCardValue` (#501 gap 3): each card drawn or discarded by a target's effects. */
  cardValue = 0,
): RemovalVerdict[] {
  // `rank`: a pick open for a priced removal card's ability scores each option (its best end).
  const picking =
    rank &&
    state.pendingChoice?.player === me &&
    state.resolution?.standby.master === me
      ? (state.cards[state.resolution.standby.sourceCardId]?.deckCardNumber ??
        "")
      : null;
  if (picking === null && state.pendingChoice) return [];
  if (state.turnPlayer !== me) return [];
  const player = state.players.find((p) => p.id === me);
  const opponent = state.players.find((p) => p.id !== me);
  if (!player || !opponent) return [];
  const tops = (s: GameState) => {
    const them = s.players.find((p) => p.id === opponent.id);
    const out = new Map<
      string,
      {
        zone: number;
        number: string;
        power: number;
        name: string;
        card: CardInstance;
      }
    >();
    for (const [zone, stacks] of Object.entries(them?.zones ?? {}))
      for (const stack of stacks) {
        const t = stack[stack.length - 1];
        const c = t ? s.cards[t.cardId] : undefined;
        if (t && c?.type === "Battle")
          out.set(t.instanceId, {
            zone: Number(zone),
            number: c.deckCardNumber,
            // A printed -1 is a placeholder for a value that varies (Monster X EBP04-047): 0 here.
            power: Math.max(0, c.counterOrThreat ?? 0),
            name: c.name,
            card: t,
          });
      }
    return out;
  };
  const before = tops(state);
  const out: RemovalVerdict[] = [];
  for (const a of actions) {
    let card: string;
    if (picking !== null) {
      if (a.type !== "choose") continue;
      card = picking;
    } else {
      if (a.type !== "activateStrategy") continue;
      const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
      card = state.cards[c?.cardId ?? -1]?.deckCardNumber ?? "";
    }
    const price = prices[card];
    if (price === undefined) continue;
    // The states the activation can end in: the first option at each of its picks, or with
    // `rank` every pick (at most RANK_LIMIT ends), each scored; the best counts.
    const ends = rank ? removalEnds(state, a, me) : firstEnd(state, a, me);
    if (ends.length === 0) continue;
    let best: Omit<RemovalVerdict, "action" | "card" | "price"> | null = null;
    for (const s of ends) {
      const v = scoreEnd(s);
      if (!best || v.score > best.score) best = v;
      else if (v.always)
        best = { ...(best as object), always: true } as typeof v;
    }
    if (best) out.push({ action: a, card, price, ...best });
  }
  return out;

  /** One end state's score: the targets it removed, and whether it wins or stops a loss. */
  function scoreEnd(
    s: GameState,
  ): Omit<RemovalVerdict, "action" | "card" | "price"> {
    if (!player || !opponent) return { score: 0, always: false, targets: [] };
    const after = tops(s);
    // #622: the drop in their total counter power, for the bonuses the removed cards gave.
    const them = (x: GameState) => x.players.find((p) => p.id === opponent.id);
    const drop = boost
      ? Math.max(
          0,
          counterPowerOf(state, them(state)!) -
            counterPowerOf(s, them(s) ?? them(state)!),
        )
      : 0;
    let score = 0;
    let fromIfLeft = 0;
    const targets: string[] = [];
    for (const [id, t] of before) {
      if (after.has(id)) continue;
      targets.push(t.name);
      // A zone 8 card blocks your invasion win only once your monster can reach it.
      const blocks = t.zone === 8 && (player.monsterPosition ?? 0) >= LOSS_ZONE;
      // #501 (Nov 20): the larger of its counter power now and its threat if left.
      const left = ifLeft
        ? threatIfLeft(state, opponent.id, t.card, me, cardValue)
        : 0;
      // #622: or what it adds to their other cards (City of Tokyo: printed 0, up to +10,000).
      const base = Math.max(t.power, left, boost ? boostOf(t.number) : 0);
      const worth =
        base +
        (blocks ? BLOCKER_BONUS : 0) +
        (guard && protectsOthers(t.number) ? GUARD_BONUS : 0);
      const factor = recursFromDiscard(t.number) ? COMES_BACK : 1;
      score += worth * factor;
      fromIfLeft += (base - t.power) * factor;
    }
    // #622: the measured drop, when it's more than the targets' own scores add up to.
    if (boost && drop > score) score = drop;
    // `removalGuard`: their counter is made now and not once the targets are gone (once per removal).
    if (
      guard &&
      targets.length > 0 &&
      counters(state, opponent.id) &&
      !counters(s, opponent.id)
    )
      score += GUARD_BONUS;
    const wins =
      s.turnPlayer === me &&
      !s.pendingChoice &&
      getLegalActions(s, me).some(
        (x) => x.type === "invade" && winsNow(s, x, me),
      );
    const stopsLoss =
      (opponent.monsterPosition ?? 0) >= LOSS_ZONE &&
      !counters(state, me) &&
      counters(s, me);
    return {
      score,
      always: wins || stopsLoss,
      targets,
      ...(ifLeft ? { ifLeft: fromIfLeft } : {}),
    };
  }
}

/** Rule 35 (`removalRank`): the most end states a removal's picks are tried in. */
const RANK_LIMIT = 24;

/** The activation's end with the first option at each of the bot's picks (the old way). */
function firstEnd(state: GameState, a: Action, me: PlayerId): GameState[] {
  try {
    let s = advanceToDecision(applyAction(state, a));
    for (let i = 0; i < 10 && s.pendingChoice?.player === me; i++) {
      const first = getLegalActions(s, me).find((x) => x.type === "choose");
      if (!first) break;
      s = advanceToDecision(applyAction(s, first));
    }
    return [s];
  } catch {
    return [];
  }
}

/**
 * `removalRank` (#501 gap 1): every end the activation (or a pick already open) can reach through
 * the bot's own picks, at most RANK_LIMIT; the opponent's picks end the look.
 */
export function removalEnds(
  state: GameState,
  start: Action | null,
  me: PlayerId,
): GameState[] {
  const out: GameState[] = [];
  const walk = (s: GameState, depth: number) => {
    if (out.length >= RANK_LIMIT) return;
    if (s.pendingChoice?.player === me && depth < 10) {
      for (const x of getLegalActions(s, me)) {
        if (x.type !== "choose") continue;
        let t: GameState;
        try {
          t = advanceToDecision(applyAction(s, x));
        } catch {
          continue;
        }
        walk(t, depth + 1);
      }
      return;
    }
    out.push(s);
  };
  try {
    walk(start ? advanceToDecision(applyAction(state, start)) : state, 0);
  } catch {
    return out;
  }
  return out;
}

/**
 * `removalBoost` (#622): the counter power a card's continuous abilities can add to its owner's
 * other cards, every bonus counted (the most it can be worth while it stays), from its data.
 */
export function boostOf(deckCardNumber: string): number {
  let total = 0;
  for (const ability of getCardAbilities(deckCardNumber).abilities) {
    const a = ability as unknown as Json;
    if (a["kind"] !== "continuous") continue;
    for (const m of (a["modifiers"] as Json[] | undefined) ?? []) {
      const target = m["target"] as Json | undefined;
      if (
        m["stat"] === "counterPower" &&
        typeof m["amount"] === "number" &&
        m["amount"] > 0 &&
        target?.["owner"] === "you" &&
        target["other"] === true
      )
        total += m["amount"];
    }
  }
  return total;
}

/** Rule 35 (#501): the removal activations below their price (and not winning or stopping a loss). */
export function removalBelowPrice(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  prices: Readonly<Record<string, number>> = REMOVAL_PRICE,
  ifLeft = false,
  boost = false,
  rank = false,
  guard = false,
  cardValue = 0,
): Action[] {
  if (state.pendingChoice) return [];
  return removalVerdicts(
    state,
    actions,
    me,
    prices,
    ifLeft,
    boost,
    rank,
    guard,
    cardValue,
  )
    .filter((v) => !v.always && v.score < v.price)
    .map((v) => v.action);
}

/**
 * Rule 35, `removalRank` (#501 gap 1): at a pick for a priced removal card's ability, the options
 * whose best end scores highest (a preference toward the target worth most).
 */
export function removalBestPicks(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  prices: Readonly<Record<string, number>> = REMOVAL_PRICE,
  ifLeft = false,
  boost = false,
  guard = false,
  cardValue = 0,
): Action[] {
  if (state.pendingChoice?.player !== me) return [];
  const verdicts = removalVerdicts(
    state,
    actions,
    me,
    prices,
    ifLeft,
    boost,
    true,
    guard,
    cardValue,
  );
  if (verdicts.length < 2) return [];
  const top = Math.max(...verdicts.map((v) => v.score));
  const best = verdicts.filter((v) => v.score === top).map((v) => v.action);
  // Every option scoring the same says nothing.
  return best.length === verdicts.length ? [] : best;
}

/** Rule 26: an [invading] ability's under-count condition (`>= N` cards under it), if it has one. */
function invadingNeeds(deckCardNumber: string | undefined): number | null {
  if (!deckCardNumber) return null;
  for (const ability of getCardAbilities(deckCardNumber).abilities) {
    const a = ability as unknown as Json;
    const trigger = a["trigger"] as Json | undefined;
    if (a["kind"] !== "triggered" || trigger?.["on"] !== "invading") continue;
    const condition = a["condition"] as Json | undefined;
    const count = condition?.["count"] as Json | undefined;
    if (
      count?.["area"] === "under" &&
      count["stackOf"] === "this" &&
      condition?.["op"] === ">=" &&
      typeof condition["value"] === "number"
    )
      return condition["value"];
  }
  // No [invading] ability with an under-count condition: nothing to keep active (rule 26 is for
  // modes a stack unlocks).
  return null;
}

/** Rule 26: whether a card has an [invading] ability (a stack of it keeps one). */
function hasInvading(deckCardNumber: string): boolean {
  return getCardAbilities(deckCardNumber).abilities.some((ability) => {
    const a = ability as unknown as Json;
    return (
      a["kind"] === "triggered" &&
      (a["trigger"] as Json | undefined)?.["on"] === "invading"
    );
  });
}

/** Rule 26: monster plays that bury an active [invading] ability while an invasion is legal. */
function buriedInvadingPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  const top = player?.invadingMonsterZone.at(-1);
  if (!player || !top || state.pendingChoice) return [];
  const needs = invadingNeeds(state.cards[top.cardId]?.deckCardNumber);
  if (needs === null || player.invadingMonsterZone.length - 1 < needs)
    return [];
  if (!actions.some((a) => a.type === "invade" || a.type === "invadeFromDeck"))
    return [];
  const making = counterPlays(state, actions, me, true);
  return actions.filter((a) => {
    if (a.type !== "playMonster") return false;
    const c = [...player.hand, ...player.monsterDeck].find(
      (h) => h.instanceId === a.cardInstanceId,
    );
    const number = c ? state.cards[c.cardId]?.deckCardNumber : undefined;
    if (number && hasInvading(number)) return false;
    return !making.has(a) && !winsNow(state, a, me);
  });
}

/** Rule 27: a hand discard's strategy picks while a battle card out of reach can go instead. */
function strategyDiscards(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const choice = state.pendingChoice;
  const player = state.players.find((p) => p.id === me);
  const opponent = state.players.find((p) => p.id !== me);
  if (
    !choice ||
    !player ||
    !opponent ||
    choice.player !== me ||
    (choice.rule !== "5.7.1" && choice.rule !== "5.7.2")
  )
    return [];
  const picks = actions.filter(
    (a): a is Extract<Action, { type: "choose" }> =>
      a.type === "choose" &&
      player.hand.some((h) => h.instanceId === a.optionId),
  );
  const cardOf = (a: Extract<Action, { type: "choose" }>) => {
    const c = player.hand.find((h) => h.instanceId === a.optionId);
    return c ? state.cards[c.cardId] : undefined;
  };
  // 8.2.1: rank at most the zone of the opponent's monster; by your next turn it is 2 zones on.
  const reach = (opponent.monsterPosition ?? 0) + 2;
  const outOfReach = picks.some((a) => {
    const card = cardOf(a);
    return card?.type === "Battle" && (card.rank ?? 0) > reach;
  });
  if (!outOfReach) return [];
  return picks.filter((a) => cardOf(a)?.type === "Strategy");
}

/** Rule 28: a hand discard's picks of your only copy of a lower-rank monster card. */
function lowRankDiscards(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const choice = state.pendingChoice;
  const player = state.players.find((p) => p.id === me);
  if (
    !choice ||
    !player ||
    choice.player !== me ||
    (choice.rule !== "5.7.1" && choice.rule !== "5.7.2")
  )
    return [];
  const monsterPick = (a: Action) => {
    if (a.type !== "choose") return undefined;
    const c = player.hand.find((h) => h.instanceId === a.optionId);
    const card = c ? state.cards[c.cardId] : undefined;
    return card?.type === "Monster" && card.rank !== null ? card : undefined;
  };
  const copies = (name: string) =>
    player.hand.filter((h) => rulesNameOfId(state, h.cardId) === name).length;
  const picks = actions.filter((a) => monsterPick(a) !== undefined);
  return picks.filter((a) => {
    const card = monsterPick(a);
    if (!card || copies(rulesNameOf(card)) > 1) return false;
    // Another monster card can go instead: a higher rank, or a spare copy.
    return picks.some((b) => {
      const other = monsterPick(b);
      return (
        b !== a &&
        other !== undefined &&
        ((other.rank ?? 0) > (card.rank ?? 0) || copies(rulesNameOf(other)) > 1)
      );
    });
  });
}

/** Rule 24: discards of other cards while one that comes back from the discard pile can go. */
function recurringDiscards(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  if (!player) return [];
  const recurs = (cardId: number | null | undefined) =>
    cardId !== null &&
    cardId !== undefined &&
    recursFromDiscard(state.cards[cardId]?.deckCardNumber ?? "");
  const choice = state.pendingChoice;
  // Discarding down (5.7.2): the picks of other cards while a recurring one is offered.
  if (choice?.player === me && choice.rule === "5.7.2") {
    const cardOf = (optionId: string) =>
      choice.options.find((o) => o.id === optionId)?.cardId;
    const picks = actions.filter(
      (a): a is Extract<Action, { type: "choose" }> => a.type === "choose",
    );
    if (!picks.some((a) => recurs(cardOf(a.optionId)))) return [];
    return picks.filter((a) => !recurs(cardOf(a.optionId)));
  }
  if (choice) return [];
  // Paying for an invasion: the other payments while a recurring card can pay.
  const invades = actions.filter(
    (a): a is Extract<Action, { type: "invade" }> => a.type === "invade",
  );
  const payWith = (a: Extract<Action, { type: "invade" }>) =>
    player.hand.find((h) => h.instanceId === a.cardInstanceId)?.cardId;
  if (!invades.some((a) => recurs(payWith(a)))) return [];
  return invades.filter((a) => !recurs(payWith(a)));
}

/** Rule 22's search budget (states visited) for a way an activation destroys something. */
const FIZZLE_BUDGET = 60;

/** Rule 22: a strategy whose effects only destroy the opponent's battle cards. */
function destroysOnly(card: GameState["cards"][number] | undefined): boolean {
  if (card?.type !== "Strategy") return false;
  const parts = nested(getCardAbilities(card.deckCardNumber).abilities);
  const effects = parts.filter((p) => typeof p["effect"] === "string");
  const isDestroy = (e: Json) => {
    if (e["effect"] !== "destroy") return false;
    const select = ((e["target"] as Json | undefined)?.["select"] ??
      {}) as Json;
    return select["owner"] === "opponent" && select["area"] === "zones";
  };
  const plumbing = new Set(["chooseOne", "chooseZone"]);
  return (
    effects.some(isDestroy) &&
    effects.every((e) => isDestroy(e) || plumbing.has(e["effect"] as string))
  );
}

/**
 * Rule 30: at a choice of a destroy-only strategy's resolution (its mode, zone or target), the
 * answers whose best follow-ups destroy fewer of the opponent's zone stacks than another's.
 */
function weakerModes(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const choice = state.pendingChoice;
  if (choice?.player !== me) return [];
  const opponent = state.players.find((p) => p.id !== me);
  if (!opponent) return [];
  const source = choice.options
    .find((o) => o.abilityId)
    ?.abilityId?.split("#")[0];
  const card = Object.values(state.cards).find(
    (c) => c.deckCardNumber === source,
  );
  if (!destroysOnly(card)) return [];
  const theirCards = (s: GameState) => {
    const o = s.players.find((p) => p.id === opponent.id);
    return o
      ? Object.values(o.zones).reduce((n, stacks) => n + stacks.length, 0)
      : 0;
  };
  const before = theirCards(state);
  const step = (s: GameState, a: Action) => {
    try {
      return advanceToDecision(applyAction(s, a));
    } catch {
      return null;
    }
  };
  const modes = actions.filter((a) => a.type === "choose");
  // The most of their cards each mode can destroy, the bot answering its own choices.
  const most = modes.map((mode) => {
    let budget = FIZZLE_BUDGET;
    const best = (s: GameState | null): number => {
      if (!s || budget-- <= 0) return 0;
      const now = before - theirCards(s);
      if (s.pendingChoice?.player !== me) return now;
      return getLegalActions(s, me)
        .filter((x) => x.type === "choose")
        .reduce((m, x) => Math.max(m, best(step(s, x))), now);
    };
    return best(step(state, mode));
  });
  const top = Math.max(0, ...most);
  return modes.filter((_, i) => (most[i] ?? 0) < top);
}

/** Rule 22: activations of destroy-only strategies that destroy nothing, however they're answered. */
function fizzlingStrategies(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  if (state.pendingChoice || state.turnPlayer !== me) return [];
  const player = state.players.find((p) => p.id === me);
  const opponent = state.players.find((p) => p.id !== me);
  if (!player || !opponent) return [];
  const theirCards = (s: GameState) => {
    const o = s.players.find((p) => p.id === opponent.id);
    return o
      ? Object.values(o.zones).reduce((n, stacks) => n + stacks.length, 0)
      : 0;
  };
  const before = theirCards(state);
  const step = (s: GameState, a: Action) => {
    try {
      return advanceToDecision(applyAction(s, a));
    } catch {
      return null;
    }
  };
  return actions.filter((a) => {
    if (a.type !== "activateStrategy") return false;
    const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
    if (!destroysOnly(c ? state.cards[c.cardId] : undefined)) return false;
    let budget = FIZZLE_BUDGET;
    // Some answer to the bot's own choices destroys one of their cards: it does something.
    const destroys = (s: GameState | null): boolean => {
      if (!s || budget-- <= 0) return budget <= 0;
      if (theirCards(s) < before) return true;
      if (s.pendingChoice?.player !== me) return false;
      return getLegalActions(s, me)
        .filter((x) => x.type === "choose")
        .some((x) => destroys(step(s, x)));
    };
    return !destroys(step(state, a));
  });
}

/**
 * Rule 23: plays on top of your own battle card while an empty zone off your path is legal. With
 * `token` (rule 23b), when no such zone is, plays on top of it while a play over your own token is.
 */
/**
 * Rule 22b: a strategy whose abilities are all one-shot (no continuous one keeps it working). With
 * `lasting` (`lastingTriggers`, Dec 18), a triggered ability that fires later, not on being placed
 * (a phase, a card played, rage changing, leaving the zone: Crystal Prison EBP05-058), keeps it
 * working too.
 */
function oneShotStrategy(
  card: GameState["cards"][number] | undefined,
  lasting = false,
): boolean {
  if (card?.type !== "Strategy") return false;
  const abilities = getCardAbilities(card.deckCardNumber).abilities;
  return (
    abilities.length > 0 &&
    abilities.every((a) => (a as unknown as Json)["kind"] !== "continuous") &&
    !(
      lasting &&
      abilities.some(
        (a) =>
          a.kind === "triggered" && a.trigger.on !== "placedInStrategyZone",
      )
    )
  );
}

/**
 * Rule 22b: the public position an activation can change, as text: each player's monster (zone,
 * stack), zones, rage, discard pile, and deck, hand and monster deck counts. `skip` is the
 * activated card's id, left out of the discard pile so its own trip there doesn't count.
 */
function publicPosition(s: GameState, skip: number): string {
  return JSON.stringify(
    s.players.map((p) => {
      const ids = (cards: readonly { cardId: number }[]) =>
        cards.map((c) => c.cardId);
      const discard = ids(p.discard);
      const at = discard.indexOf(skip);
      if (at >= 0) discard.splice(at, 1);
      return [
        p.monsterPosition,
        ids(p.invadingMonsterZone),
        ([1, 2, 3, 4, 5, 6, 7, 8] as const).map((z) =>
          p.zones[z].map((st) => ids(st)),
        ),
        p.rage,
        discard.sort((a, b) => a - b),
        p.deck.length,
        p.monsterDeck.length,
      ];
    }),
  );
}

/** Rule 22b: activations of one-shot strategies that change nothing, however they're answered. */
function idleStrategies(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  lasting = false,
  asksOpponent = false,
): Action[] {
  if (state.pendingChoice || state.turnPlayer !== me) return [];
  const player = state.players.find((p) => p.id === me);
  if (!player) return [];
  const step = (s: GameState, a: Action) => {
    try {
      return advanceToDecision(applyAction(s, a));
    } catch {
      return null;
    }
  };
  return actions.filter((a) => {
    if (a.type !== "activateStrategy") return false;
    const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
    const card = c ? state.cards[c.cardId] : undefined;
    if (!c || !oneShotStrategy(card, lasting)) return false;
    // The exception: a spare copy may go as the turn's hand-cycling play.
    if (player.hand.filter((h) => h.cardId === c.cardId).length >= 2)
      return false;
    // Hand counts change by the card itself; the rest of the position is what the effect moves.
    const before = publicPosition(state, c.cardId);
    let budget = FIZZLE_BUDGET;
    const changes = (s: GameState | null): boolean => {
      if (!s || budget-- <= 0) return budget <= 0;
      if (publicPosition(s, c.cardId) !== before) return true;
      // `idleAsksOpponent` (Dec 20): the effect is followed through the opponent's choices too,
      // since it can wait on one before changing anything (Humanity's Crime and Punishment
      // ESD03-008 asks which battle card they keep before it destroys the rest). Without it, a
      // choice of theirs ends the search as "no change", as before.
      const chooser = s.pendingChoice?.player;
      if (chooser === undefined || (chooser !== me && !asksOpponent))
        return false;
      return getLegalActions(s, chooser)
        .filter((x) => x.type === "choose")
        .some((x) => changes(step(s, x)));
    };
    return !changes(step(state, a));
  });
}

/** Rule 23: plays on top of your own battle card while an empty zone off your path is legal. */
function ownCoverPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  token = false,
): Action[] {
  const player = state.players.find((p) => p.id === me);
  if (!player || state.pendingChoice) return [];
  const at = player.monsterPosition ?? 0;
  // Your monster's next two zones: an empty zone there isn't a safe one (its advance crushes it).
  const onPath = (zone: number) => zone > at && zone <= at + 2;
  const coversOwn = (zone: ZoneNumber) =>
    player.zones[zone].some((stack) => {
      const top = stack[stack.length - 1];
      return top !== undefined && state.cards[top.cardId]?.type === "Battle";
    });
  const byCard = new Map<string, Extract<Action, { type: "playBattle" }>[]>();
  for (const a of actions)
    if (a.type === "playBattle")
      byCard.set(a.cardInstanceId, [
        ...(byCard.get(a.cardInstanceId) ?? []),
        a,
      ]);
  const dead: Action[] = [];
  for (const [id, plays] of byCard) {
    const c = player.hand.find((h) => h.instanceId === id);
    if (columnCard(c ? state.cards[c.cardId] : undefined)) continue;
    const safe = plays.some(
      (a) => !a.onTop && player.zones[a.zone].length === 0 && !onPath(a.zone),
    );
    // Rule 23b: your own token on top of a zone (9.1.2.2) is the cheaper card to cover.
    const overToken = plays.some(
      (a) =>
        !a.onTop &&
        player.zones[a.zone].some((stack) => {
          const top = stack[stack.length - 1];
          return top !== undefined && state.cards[top.cardId]?.type === "Token";
        }),
    );
    if (token ? !safe && overToken : safe)
      for (const a of plays) if (!a.onTop && coversOwn(a.zone)) dead.push(a);
  }
  return dead;
}

/** Rule 8: plays of zone-limited cards outside their zones, while a play inside them is legal. */
function zoneLimitedPlays(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  if (state.pendingChoice) return [];
  const player = state.players.find((p) => p.id === me);
  if (!player) return [];
  const dead: Action[] = [];
  const byCard = new Map<string, Extract<Action, { type: "playBattle" }>[]>();
  for (const a of actions)
    if (a.type === "playBattle")
      byCard.set(a.cardInstanceId, [
        ...(byCard.get(a.cardInstanceId) ?? []),
        a,
      ]);
  for (const [id, plays] of byCard) {
    const c = player.hand.find((h) => h.instanceId === id);
    const zones = boostedZones(c ? state.cards[c.cardId] : undefined);
    if (zones.length === 0) continue;
    if (!plays.some((a) => zones.includes(a.zone))) continue;
    for (const a of plays) if (!zones.includes(a.zone)) dead.push(a);
  }
  return dead;
}

/**
 * Rule 10: plays that advance the opponent's monster with no counter or zone 8 block to follow.
 * `leave`: a hand card judged by its own rule instead (Operation Yahata EBP05-067, card rule 52).
 */
function unsafeAdvances(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  leave?: string,
): Action[] {
  if (state.pendingChoice || state.turnPlayer !== me) return [];
  const before =
    state.players.find((p) => p.id !== me)?.monsterPosition ?? null;
  if (before === null) return [];
  const dead: Action[] = [];
  for (const a of actions) {
    if (a.type === "pass" || a.type === "concede" || a.type === "invade")
      continue;
    if (leave !== undefined && "cardInstanceId" in a) {
      const card = state.players
        .find((p) => p.id === me)
        ?.hand.find((c) => c.instanceId === a.cardInstanceId);
      if (card && state.cards[card.cardId]?.deckCardNumber === leave) continue;
    }
    let after: GameState;
    try {
      after = settleOwnChoices(advanceToDecision(applyAction(state, a)), me);
    } catch {
      continue;
    }
    if (after.result) continue;
    const at = after.players.find((p) => p.id !== me)?.monsterPosition ?? null;
    if (at === null || at <= before || at < 6) continue;
    if (after.pendingChoice || after.turnPlayer !== me) continue;
    const legal = getLegalActions(after, me);
    const safe =
      counters(after, me) ||
      blocked(after, me) ||
      playsReaching(after, legal, me, (s) => counters(s, me) || blocked(s, me))
        .size > 0;
    if (!safe) dead.push(a);
  }
  return dead;
}

/** Rule 12: Evolution picks no stronger than the card they'd stack on. */
export function weakEvolutions(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const choice = state.pendingChoice;
  if (
    choice?.player !== me ||
    choice.kind !== "target" ||
    choice.rule !== "12.6.2"
  )
    return [];
  const base = sourceOf(state);
  const floor = base?.counterOrThreat ?? null;
  if (floor === null) return [];
  const options = new Map(choice.options.map((o) => [o.id, o.cardId]));
  const weak = actions.filter((a) => {
    if (a.type !== "choose") return false;
    const cardId = options.get(a.optionId);
    if (cardId === null || cardId === undefined) return false;
    const card = state.cards[cardId];
    return (card?.counterOrThreat ?? 0) <= floor;
  });
  // Something stays: a stronger pick, or "done".
  return actions.some((a) => a.type === "choose" && !weak.includes(a))
    ? weak
    : [];
}

/** Rule 13: the Awakening zone a card's [enter] needs, or `null`. */
export function enterAwakening(deckCardNumber: string): number | null {
  for (const ability of getCardAbilities(deckCardNumber).abilities) {
    const a = ability as unknown as Json;
    if ((a["trigger"] as Json | undefined)?.["on"] !== "enter") continue;
    const gate = ((a["gates"] as Json[] | undefined) ?? []).find(
      (g) => g["gate"] === "awakening",
    );
    if (typeof gate?.["zone"] === "number") return gate["zone"];
  }
  return null;
}

/** Rule 13: plays of Awakening-[enter] cards before the invasion that would wake them. */
function earlyAwakenings(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  if (state.pendingChoice || state.turnPlayer !== me) return [];
  const player = state.players.find((p) => p.id === me);
  const at = player?.monsterPosition ?? null;
  if (!player || at === null) return [];
  const invasions = actions.filter((a) => a.type === "invade");
  if (invasions.length === 0) return [];
  // How far an invasion this turn takes the monster (the best of them).
  let reach: number = at;
  for (const a of invasions) {
    try {
      const after = advanceToDecision(applyAction(state, a));
      const pos = after.players.find((p) => p.id === me)?.monsterPosition;
      if (typeof pos === "number") reach = Math.max(reach, pos);
    } catch {
      continue;
    }
  }
  return actions.filter((a) => {
    if (a.type !== "playBattle") return false;
    const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
    const data = c ? state.cards[c.cardId] : undefined;
    const need = data ? enterAwakening(data.deckCardNumber) : null;
    return need !== null && at < need && reach >= need;
  });
}

/** Rule 14: the turns (game turns) in which rage discards wait until they're needed. */
const EARLY_RAGE_TURNS = 2;

/** Rule 14: early rage discards that aren't on a way to the counter or a block. */
function earlyRage(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  own: Decklist | undefined,
  options: CardRulesOptions,
): Action[] {
  if (state.pendingChoice || state.turnPlayer !== me) return [];
  // #497: a SpaceG list rages from turn 1 (its plan's rule 3).
  if (options.spacegEarlyRage !== false && isSpaceGDeck(own)) return [];
  // #534 (`noPlanEarlyRage`): a deck the bot has no plan for rages from turn 1 too; the search
  // sets this only for such a deck (a caller that doesn't keeps the hold).
  if (options.noPlanEarlyRage === true) return [];
  if (state.turn > EARLY_RAGE_TURNS) return [];
  const rages = actions.filter((a) => a.type === "gainRage");
  if (rages.length === 0) return [];
  // Needed: on a way to the counter (while it isn't made yet) or to a zone 8 block.
  const needed = new Set([
    ...(counters(state, me)
      ? []
      : playsReaching(state, actions, me, (s) => counters(s, me))),
    ...blockingPlays(state, actions, me),
  ]);
  return rages.filter((a) => !needed.has(a));
}

/** Rule 15: the zone a monster card's ability fires on reaching ("advanced" into it), or `null`. */
export function reachZone(deckCardNumber: string): number | null {
  for (const ability of getCardAbilities(deckCardNumber).abilities) {
    const trigger = (ability as unknown as Json)["trigger"] as Json | undefined;
    if (
      trigger?.["on"] === "advanced" &&
      trigger["whose"] === "this" &&
      typeof trigger["toZone"] === "number"
    )
      return trigger["toZone"];
  }
  return null;
}

/** Rule 15: monster plays whose reach-a-zone ability can't fire this turn, and that aren't needed. */
function heldMonsters(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  if (state.pendingChoice || state.turnPlayer !== me) return [];
  const player = state.players.find((p) => p.id === me);
  const at = player?.monsterPosition ?? null;
  if (!player || at === null) return [];
  const plays = actions.filter((a) => {
    if (a.type !== "playMonster") return false;
    const c = player.hand.find((h) => h.instanceId === a.cardInstanceId);
    const data = c ? state.cards[c.cardId] : undefined;
    return data ? reachZone(data.deckCardNumber) !== null : false;
  });
  if (plays.length === 0) return [];
  // The furthest the monster gets this turn: its best invasion, then the end-phase advance.
  let reach: number = at;
  for (const a of actions) {
    if (a.type !== "invade") continue;
    try {
      const pos = advanceToDecision(applyAction(state, a)).players.find(
        (p) => p.id === me,
      )?.monsterPosition;
      if (typeof pos === "number") reach = Math.max(reach, pos);
    } catch {
      continue;
    }
  }
  reach += 1;
  const others = actions.filter(
    (a) => a.type !== "pass" && a.type !== "concede" && !plays.includes(a),
  );
  if (others.length === 0) return [];
  // Needed now: on a way to the counter, while it isn't made yet.
  const needed = counters(state, me)
    ? new Set<Action>()
    : playsReaching(state, actions, me, (s) => counters(s, me));
  return plays.filter((a) => {
    const c = player.hand.find(
      (h) => a.type === "playMonster" && h.instanceId === a.cardInstanceId,
    );
    const zone = c
      ? reachZone(state.cards[c.cardId]?.deckCardNumber ?? "")
      : null;
    return zone !== null && reach < zone && !needed.has(a);
  });
}

/** Rule 16: what a mode can change, public and private (zones, hands, piles, rage, monsters). */
function fingerprint(state: GameState): string {
  return JSON.stringify(
    state.players.map((p) => [
      p.hand.map((c) => c.instanceId),
      p.discard.length,
      p.deck.length,
      Object.values(p.zones).map((stacks) =>
        stacks.map((stack) => stack.map((c) => c.instanceId)),
      ),
      p.rage,
      p.monsterPosition,
    ]),
  );
}

/** Rule 18: Mecha-King Ghidorah, whose rank drops for each King Ghidorah card in your discard pile. */
const MECHA_KING = "EBP02-068";
/** #818 (`mechaKingEbp05`): its EBP05 print, with the same play rule (8.2.1). */
const MECHA_KING_EBP05 = "EBP05-049";

/** Rule 18: answers every choice (anyone's) with its first option, back to a play timing. */
function settleAll(state: GameState): GameState {
  let s = state;
  for (let i = 0; i < 20 && s.pendingChoice && !s.result; i++) {
    const c = s.pendingChoice;
    const first = getLegalActions(s, c.player).find(
      (a) => a.type !== "concede",
    );
    if (!first) break;
    s = advanceToDecision(applyAction(s, first));
  }
  return s;
}

/** Rule 18: whether, from `s`, a Mecha-King Ghidorah can be played or the counter made this turn. */
function mechaKingOrCounter(s: GameState, me: PlayerId, ebp05 = true): boolean {
  if (s.result || s.turnPlayer !== me) return false;
  const legal = getLegalActions(s, me);
  const player = s.players.find((p) => p.id === me);
  const mechaKing = legal.some((a) => {
    if (a.type !== "playBattle") return false;
    const n =
      s.cards[
        player?.hand.find((c) => c.instanceId === a.cardInstanceId)?.cardId ??
          -1
      ]?.deckCardNumber;
    return n === MECHA_KING || (ebp05 && n === MECHA_KING_EBP05);
  });
  return (
    mechaKing ||
    counters(s, me) ||
    playsReaching(s, legal, me, (x) => counters(x, me)).size > 0
  );
}

/** Rule 18: mill modes of my "choose one" while a mode makes the opponent discard. */
function millModes(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  ebp05 = true,
): Action[] {
  const choice = state.pendingChoice;
  if (choice?.player !== me || choice.kind !== "option") return [];
  const mine = (s: GameState) => s.players.find((p) => p.id === me);
  const theirs = (s: GameState) => s.players.find((p) => p.id !== me);
  const before = { me: mine(state), them: theirs(state) };
  const discards: GameState[] = [];
  const mills: { action: Action; after: GameState }[] = [];
  for (const a of actions) {
    if (a.type !== "choose") continue;
    let after: GameState;
    try {
      after = advanceToDecision(applyAction(state, a));
    } catch {
      continue;
    }
    const them = theirs(after);
    const you = mine(after);
    if (!them || !you || !before.me || !before.them) continue;
    // The opponent answers a discard, or their hand shrinks.
    if (
      after.pendingChoice?.player === them.id ||
      them.hand.length < before.them.hand.length
    ) {
      discards.push(settleAll(after));
      continue;
    }
    // Only your own deck went to your discard pile.
    const settled = settleOwnChoices(after, me);
    const youNow = mine(settled);
    if (
      youNow &&
      youNow.deck.length < before.me.deck.length &&
      youNow.discard.length > before.me.discard.length &&
      youNow.hand.length === before.me.hand.length &&
      theirs(settled)?.hand.length === before.them.hand.length
    )
      mills.push({ action: a, after: settled });
  }
  if (discards.length === 0 || mills.length === 0) return [];
  const discardEnables = discards.some((s) => mechaKingOrCounter(s, me, ebp05));
  return mills
    .filter(
      ({ after }) => discardEnables || !mechaKingOrCounter(after, me, ebp05),
    )
    .map(({ action }) => action);
}

/** Rule 16: the modes of my "choose one" that change nothing, while another mode does something. */
function idleModes(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
): Action[] {
  const choice = state.pendingChoice;
  if (choice?.player !== me || choice.kind !== "option") return [];
  const before = fingerprint(state);
  const idle: Action[] = [];
  let useful = 0;
  for (const a of actions) {
    if (a.type !== "choose") continue;
    let after: GameState;
    try {
      after = settleOwnChoices(advanceToDecision(applyAction(state, a)), me);
    } catch {
      useful++;
      continue;
    }
    // The opponent answering (a discard) or any change is something.
    if (after.pendingChoice || after.result || fingerprint(after) !== before)
      useful++;
    else idle.push(a);
  }
  return useful > 0 ? idle : [];
}

/** Switches for checks of a card rule against its earlier form. */
/**
 * The card rules' switches (#402): one key per `cardRules` switch file, each rule on unless its
 * key is `false`. The switch's file says what its rule does.
 */
export type CardRulesOptions = GroupOptions<"cardRules">;

/** The legal actions the card rules leave out, judged on `state` (the first determinization). */
export function cardRulesDead(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  /** The bot's own decklist (rule 6), when known. */
  own?: Decklist,
  options: CardRulesOptions = {},
  /** #478: where each rule reports the moves it removes (it changes nothing). */
  trace?: TraceSink,
): Set<Action> {
  const dead = new Set<Action>();
  const add = (id: string, found: Iterable<Action>) => {
    const list = [...found];
    for (const action of list) dead.add(action);
    trace?.rule(id, "removed", list);
  };
  const rule1: Action[] = [];
  for (const action of actions) {
    if (action.type !== "playMonster") continue;
    const card = state.players
      .find((p) => p.id === me)
      ?.hand.find((c) => c.instanceId === action.cardInstanceId);
    const data = card ? state.cards[card.cardId] : undefined;
    if (!data || !losesWithoutStrategy(data.deckCardNumber)) continue;
    let after: GameState;
    try {
      after = settleOwnChoices(
        advanceToDecision(applyAction(state, action)),
        me,
      );
    } catch {
      continue;
    }
    if (after.result) {
      if (after.result.winner !== me) rule1.push(action);
      continue;
    }
    // The opponent answers something first: not judged.
    if (after.pendingChoice) continue;
    if (!strategyCovered(after, me)) rule1.push(action);
  }
  add("card rule 1", rule1);
  add("card rule 2", invadeIntoBlocker(state, actions, me));
  add("card rule 3", columnPlays(state, actions, me));
  add("card rule 4", recurringPlays(state, actions, me));
  add("card rule 5", spentCounters(state, actions, me));
  add("card rule 6", slowInvasions(state, actions, me, own));
  if (options.tanglerEarly !== false)
    add("card rule 29", slowInvasions(state, actions, me, own, true));
  add("card rule 8", zoneLimitedPlays(state, actions, me));
  // Card rule 52 (`yahataMath`) judges Operation Yahata EBP05-067 itself: a win now or a certain
  // counter, never a zone 8 block alone (Paul, Dec 22).
  add(
    "card rule 10",
    unsafeAdvances(
      state,
      actions,
      me,
      options.yahataMath !== false ? "EBP05-067" : undefined,
    ),
  );
  add("card rule 12", weakEvolutions(state, actions, me));
  add("card rule 13", earlyAwakenings(state, actions, me));
  add("card rule 14", earlyRage(state, actions, me, own, options));
  add("card rule 15", heldMonsters(state, actions, me));
  add("card rule 16", idleModes(state, actions, me));
  add(
    "card rule 18",
    millModes(state, actions, me, options.mechaKingEbp05 !== false),
  );
  add(
    "card rule 17",
    revengePlays(
      state,
      actions,
      me,
      options.revengeStep !== false,
      options.revengeGreenBlock !== false,
    ),
  );
  add("card rule 19", redundantStrategies(state, actions, me));
  if (options.counterAlways !== false)
    add(
      "card rule 20",
      [...droppedCounters(state, actions, me)].filter(
        (action) => !winsNow(state, action, me),
      ),
    );
  if (options.recurDiscard !== false)
    add(
      "card rule 24",
      [...recurringDiscards(state, actions, me)].filter(
        (action) => !winsNow(state, action, me),
      ),
    );
  if (options.ownPath !== false)
    add("card rule 21", ownPathPlays(state, actions, me));
  if (options.pathFarFirst !== false)
    add("card rule 53", nearPathPlays(state, actions, me));
  if (options.mirrorPushPath !== false)
    add("card rule 54", pushPathPlays(state, actions, me));
  if (options.gamResetSkip !== false)
    add("card rule 55", gamResetPlays(state, actions, me));
  if (options.keepLowRank !== false)
    add("card rule 28", lowRankDiscards(state, actions, me));
  if (options.keepStrategy !== false)
    add("card rule 27", strategyDiscards(state, actions, me));
  if (options.activeInvading !== false)
    add("card rule 26", buriedInvadingPlays(state, actions, me));
  if (options.ownBehind !== false)
    add("card rule 25", ownPathPlays(state, actions, me, true));
  if (options.ownCover !== false)
    add("card rule 23", ownCoverPlays(state, actions, me));
  if (options.modeBest !== false)
    add("card rule 30", weakerModes(state, actions, me));
  // `targetFuel` (Paul, Dec 10): a strategy one of your board cards uses from your strategy
  // zones isn't idle, whatever its own abilities do (EBP04-043's counter-under).
  const fuel = (a: Action) =>
    options.targetFuel !== false &&
    a.type === "activateStrategy" &&
    fuelsBoardCard(state, me, a.cardInstanceId);
  if (options.targetAll !== false)
    add(
      "card rule 22b",
      idleStrategies(
        state,
        actions,
        me,
        options.lastingTriggers !== false,
        options.idleAsksOpponent !== false,
      ).filter((a) => !fuel(a)),
    );
  if (options.targetCheck !== false)
    add(
      "card rule 22",
      fizzlingStrategies(state, actions, me).filter((a) => !fuel(a)),
    );
  if (options.coverToken !== false)
    add("card rule 23b", ownCoverPlays(state, actions, me, true));
  if (options.landingZone8 !== false)
    add("card rule 33", landingAtZone8(state, actions, me));
  // The card rules registered in their own files (`registry/rules.ts`), before rule 7's ways.
  let rule7StandsDown = false;
  // #621: removals rule 7's "all of them when the others leave none" doesn't bring back.
  const kept7 = new Set<Action>();
  for (const [id, removed, outranksRule7, keepUnderRule7] of cardRuleRemovals(
    { state, actions, me, own },
    options,
  )) {
    add(id, removed);
    if (outranksRule7 && removed.length > 0) rule7StandsDown = true;
    if (keepUnderRule7) for (const a of removed) kept7.add(a);
  }
  // Rule 7: a way to make the counter (#305), else to block zone 8, is taken: every other move
  // waits (but an invasion that wins now), and it outranks the others' holds. (Rule 9 alone only
  // frees holds, in `rescuedPlays`.)
  // A registered rule that outranks rule 7 (`outranksRule7`) and removed moves here: rule 7
  // stands down (#448).
  if (rule7StandsDown) RULE7_STOOD_DOWN.add(dead);
  const blocks = rule7StandsDown
    ? new Set<Action>()
    : forcedPlays(state, actions, me, options);
  if (blocks.size > 0) {
    // The ways the other card rules leave standing; all of them only when they leave none.
    const kept = [...blocks].filter((a) => !dead.has(a));
    // With none left, all of them come back, except what a `keepUnderRule7` rule removed (#621).
    const back = [...blocks].filter((a) => !kept7.has(a));
    const taken = new Set(
      kept.length > 0 ? kept : back.length > 0 ? back : blocks,
    );
    // #582: the moves rule 7 itself removes (not those another rule removed first), so the trace
    // and the Advisor can name it.
    const removed: Action[] = [];
    // `rule7Rage` (#621): a spare monster card's rage discard stays (its threat may matter more).
    const spare =
      options.rule7Rage !== false ? spareRage(state, me, taken) : null;
    for (const a of actions)
      if (
        !taken.has(a) &&
        !winsNow(state, a, me) &&
        !(spare && a.type === "gainRage" && spare(a))
      ) {
        if (!dead.has(a)) removed.push(a);
        dead.add(a);
      }
    for (const a of taken) dead.delete(a);
    trace?.rule("card rule 7", "forced", taken);
    trace?.rule("card rule 7", "removed", removed);
  }
  return dead;
}
