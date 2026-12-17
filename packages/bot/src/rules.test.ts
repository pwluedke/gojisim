import { readFileSync } from "node:fs";
import { type Card, getTokenCard } from "@gojisim/cards";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import { getAllCards } from "@gojisim/cards/test-decks";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type CardInstance,
  counterPowerOf,
  type GameRecord,
  type GameState,
  getLegalActions,
  getThreat,
  type PlayerSetup,
  type PlayerState,
  replayAll,
  startGame,
  type ZoneNumber,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { actionKey, decide, rageStopsCounter } from "./ismcts";
import { botInput, decklistsOf, seededRng } from "./input";
import {
  applyRules,
  GAM_MONSTERS,
  boostedZones,
  counterOffer,
  columnCard,
  counterOnly,
  heldCards,
  oneRankUp,
  statBoostZones,
  RULE_BONUS,
  stackFirstRage,
  feedsFromDiscard,
  columnClearer,
  invasionCanWinNow,
  HEAT_RAY_PENALTY,
  stackWants,
  crushZones,
} from "./rules";

/**
 * The play rules for Hard (#175): the card-condition readers, and each rule on a built
 * position (real cards put into a starter game at P1's main phase play timing, 7.3.2).
 */

function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(`../../cards/data/decks/${file}`, import.meta.url);
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}
const DECKS: [PlayerSetup, PlayerSetup] = [
  { id: "P1", ...official("esd01-starter.txt") },
  { id: "P2", ...official("esd02-starter.txt") },
];
const real = (number: string): Card =>
  getAllCards().find(
    (c) => c.cardNumber === number && c.parentId === null,
  ) as Card;

let nextId = 960000;
function add(state: GameState, card: Card, owner: string): CardInstance {
  state.cards = { ...state.cards, [card.id]: card };
  return { instanceId: `c${nextId++}`, cardId: card.id, owner };
}

/** P1's main phase play timing with an empty hand, its monster in zone 6. */
function base(): { state: GameState; p1: PlayerState; p2: PlayerState } {
  let state = advanceToDecision(startGame({ seed: "rules", decks: DECKS }));
  while (state.turnPlayer !== "P1" || state.pendingChoice) {
    const decider = state.pendingChoice?.player ?? state.turnPlayer;
    const choice = state.pendingChoice;
    state = advanceToDecision(
      applyAction(
        state,
        choice
          ? {
              type: "choose",
              player: decider,
              choiceId: choice.id,
              optionId: choice.options[0]!.id,
            }
          : { type: "pass", player: decider },
      ),
    );
  }
  const [p1, p2] = state.players as [PlayerState, PlayerState];
  p1.monsterPosition = 6;
  p1.discard.push(...p1.hand);
  p1.hand = [];
  p2.rage = 0;
  return { state, p1, p2 };
}

/** Makes `number` P1's invading monster (on top of the stack). */
function monster(state: GameState, p1: PlayerState, number: string) {
  p1.invadingMonsterZone.push(add(state, real(number), "P1"));
}

const rulesFor = (state: GameState) => {
  const actions = getLegalActions(state, "P1").filter(
    (a) => a.type !== "concede",
  );
  const key = (a: Action) => actionKey(state, a);
  return { actions, key, verdict: applyRules(state, actions, "P1", key) };
};

describe("card conditions (#175), read from ability data", () => {
  it("stack sizes, counter-only strategies, same-column and zone-boosted cards", () => {
    expect(stackWants(real("EBP02-051"))).toEqual([5]);
    expect(stackWants(real("EBP02-049"))).toEqual([3]);
    expect(counterOnly(real("EBP02-072"))).toBe(true);
    expect(counterOnly(real("ESD01-016"))).toBe(false);
    expect(columnCard(real("EBP02-068"))).toBe(true);
    expect(columnCard(real("EBP02-061"))).toBe(false);
    expect(boostedZones(real("EBP02-061"))).toEqual([8]);
    expect(boostedZones(real("EBP01-075"))).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("The play rules for Hard (#175)", () => {
  it("rule 2, #346: King Ghidorah (1965) EBP02-046, whose [enter] puts its same-name cards from the discard pile under it, isn't held while another copy is in the monster deck; raging it powers that copy", () => {
    const { state, p1 } = base();
    monster(state, p1, "EBP02-045");
    const kg65 = add(state, real("EBP02-046"), "P1");
    p1.hand.push(kg65);
    // No other copy: held as rule 2 says (one per rank).
    expect(heldCards(state, p1).has(kg65.instanceId)).toBe(true);
    // A second copy in the monster deck: not held.
    p1.monsterDeck.push(add(state, real("EBP02-046"), "P1"));
    expect(heldCards(state, p1).has(kg65.instanceId)).toBe(false);
    // `collectorRage=0` (the paired check's control): held again.
    expect(heldCards(state, p1, false).has(kg65.instanceId)).toBe(true);
  });

  it("rule 2 (8.5.1): one SpaceGodzilla per rank is held, never discarded for rage; a King Ghidorah card isn't", () => {
    const { state, p1 } = base();
    monster(state, p1, "EBP02-052");
    const r3a = add(state, real("EBP02-054"), "P1");
    const r3b = add(state, real("EBP02-054"), "P1");
    const kg = add(state, real("EBP02-045"), "P1");
    p1.hand.push(r3a, r3b, kg);
    const held = heldCards(state, p1);
    expect([...held]).toEqual([r3a.instanceId]);
    const { actions, key, verdict } = rulesFor(state);
    const rage = (c: CardInstance) =>
      actions.find(
        (a) => a.type === "gainRage" && a.cardInstanceId === c.instanceId,
      );
    // #189 (extra copies go to rage): copies share an action key, so the key stays for
    // the spare; only the held copy's action is ruled out. The King Ghidorah card's stays too.
    expect(verdict.dead.has(key(rage(r3a) as Action))).toBe(false);
    expect(verdict.killed.has(rage(r3a) as Action)).toBe(true);
    expect(verdict.killed.has(rage(r3b) as Action)).toBe(false);
    expect(verdict.dead.has(key(rage(kg) as Action))).toBe(false);
  });

  it("rule 3 (8.4.1): no pass while a monster card that isn't held can go to rage; pass stays once it's gone", () => {
    const { state, p1 } = base();
    monster(state, p1, "EBP02-052");
    p1.hand.push(add(state, real("EBP02-045"), "P1"));
    const { actions, key, verdict } = rulesFor(state);
    const pass = actions.find((a) => a.type === "pass") as Action;
    expect(verdict.dead.has(key(pass))).toBe(true);
    p1.hand = [];
    const after = rulesFor(state);
    expect(after.verdict.dead.has(after.key(pass))).toBe(false);
  });

  it("rule 4 (7.4.3): God of Destruction's Counterattack is held unless the counter is made, two copies counted together", () => {
    const { state, p1, p2 } = base();
    // 3 Crystals in zones 1 to 3 turn God of Destruction's Counterattack on (+20000 total each).
    const crystals = getTokenCard("Crystals");
    for (const zone of [1, 2, 3] as ZoneNumber[])
      p1.zones[zone].push([add(state, crystals, "P1")]);
    const god1 = add(state, real("EBP02-072"), "P1");
    p1.hand.push(god1);
    const power = counterPowerOf(state, p1);
    const threat0 = getThreat(state, "P2");
    // One copy short, two copies enough: the threat between power + 20000 and power + 40000.
    p2.rage = Math.ceil((power + 20001 - threat0) / 5000);
    const threat = getThreat(state, "P2");
    expect(threat).toBeGreaterThan(power + 20000);
    expect(threat).toBeLessThanOrEqual(power + 40000);
    const god = (s: GameState) =>
      rulesFor(s).actions.filter((a) => a.type === "activateStrategy");
    const one = rulesFor(state);
    expect(god(state).every((a) => one.verdict.dead.has(one.key(a)))).toBe(
      true,
    );
    // A second copy in hand with a free strategy zone, after the turn's invasion (8.6.2): the
    // first is now played.
    p1.hand.push(add(state, real("EBP02-072"), "P1"));
    state.turnFlags.invasionUsed = true;
    const two = rulesFor(state);
    expect(god(state).some((a) => !two.verdict.dead.has(two.key(a)))).toBe(
      true,
    );
    // When the counter is made, playing it is preferred, but only as a prior.
    expect(
      god(state).every((a) => two.verdict.bonus.get(two.key(a)) === RULE_BONUS),
    ).toBe(true);

    // #189: before the invasion (8.6.1 still legal) it waits, and the invasion gets the prior.
    state.turnFlags.invasionUsed = false;
    const before = rulesFor(state);
    const invasions = before.actions.filter((a) => a.type === "invade");
    expect(invasions.length).toBeGreaterThan(0);
    expect(
      god(state).every((a) => before.verdict.dead.has(before.key(a))),
    ).toBe(true);
    expect(
      invasions.every(
        (a) => before.verdict.bonus.get(before.key(a)) === RULE_BONUS,
      ),
    ).toBe(true);
  });

  it("rule 5: Mecha-King Ghidorah (23) goes in the opponent's monster column", () => {
    const { state, p1, p2 } = base();
    monster(state, p1, "EBP02-052");
    // King Ghidorah cards in the discard pile bring its rank down to 5 (2 lower each, M2).
    for (let i = 0; i < 9; i++)
      p1.discard.push(add(state, real("EBP02-046"), "P1"));
    p1.hand.push(add(state, real("EBP02-068"), "P1"));
    // 8.2.1: a battle card's rank at most the opponent's monster zone.
    p2.monsterPosition = 5;
    const { actions, key, verdict } = rulesFor(state);
    const plays = actions.filter((a) => a.type === "playBattle") as Extract<
      Action,
      { type: "playBattle" }
    >[];
    expect(plays.length).toBeGreaterThan(1);
    const alive = plays.filter((a) => !verdict.dead.has(key(a)));
    expect(alive.length).toBeGreaterThan(0);
    expect(alive.length).toBeLessThan(plays.length);
  });

  it("rule 6: Godzilla (1972) goes in zone 8: a prune while zone 8 isn't exposed, a prior while it is (#189)", () => {
    const { state, p1, p2 } = base();
    monster(state, p1, "EBP02-052");
    p1.hand.push(add(state, real("EBP02-061"), "P1"));
    const playsOf = (r: ReturnType<typeof rulesFor>) =>
      r.actions.filter((a) => a.type === "playBattle") as Extract<
        Action,
        { type: "playBattle" }
      >[];
    // 8.2.1: a battle card's rank at most the opponent's monster zone. At 5 the opponent can't
    // reach your zone 8 next turn: the plays outside zone 8 are pruned (#189).
    p2.monsterPosition = 5;
    const safe = rulesFor(state);
    const plays = playsOf(safe);
    expect(plays.some((a) => a.zone === 8)).toBe(true);
    expect(plays.some((a) => a.zone !== 8)).toBe(true);
    for (const a of plays)
      expect(safe.verdict.dead.has(safe.key(a))).toBe(a.zone !== 8);
    // At 6 with your zone 8 empty, it's exposed: zone 8 gets the prior and nothing is pruned.
    p2.monsterPosition = 6;
    const exposed = rulesFor(state);
    for (const a of playsOf(exposed)) {
      expect(exposed.verdict.dead.has(exposed.key(a))).toBe(false);
      expect(exposed.verdict.bonus.get(exposed.key(a))).toBe(
        a.zone === 8 ? RULE_BONUS : undefined,
      );
    }
  });

  it("rules act only at your own play timing", () => {
    const { state, p1 } = base();
    monster(state, p1, "EBP02-052");
    p1.hand.push(add(state, real("EBP02-045"), "P1"));
    state.turnPlayer = "P2";
    const { verdict } = rulesFor(state);
    expect(verdict.dead.size + verdict.bonus.size).toBe(0);
  });
});

describe("#189 gaps in the play rules", () => {
  it("rule 2 in a cost choice (5.7.1): a held card is left out while another option stays", () => {
    const { state, p1 } = base();
    monster(state, p1, "EBP02-052");
    const held = add(state, real("EBP02-054"), "P1");
    const other = add(state, real("EBP02-045"), "P1");
    p1.hand.push(held, other);
    state.pendingChoice = {
      id: 99,
      player: "P1",
      kind: "target",
      rule: "5.7.1",
      options: [
        { id: held.instanceId, cardId: held.cardId },
        { id: other.instanceId, cardId: other.cardId },
      ],
    } as unknown as GameState["pendingChoice"];
    const choose = (id: string): Action => ({
      type: "choose",
      player: "P1",
      choiceId: 99,
      optionId: id,
    });
    const actions = [choose(held.instanceId), choose(other.instanceId)];
    const key = (a: Action) => (a as { optionId: string }).optionId;
    const { dead } = applyRules(state, actions, "P1", key);
    expect([...dead]).toEqual([held.instanceId]);
    // The held card alone stays: something must be picked.
    expect(applyRules(state, [actions[0] as Action], "P1", key).dead.size).toBe(
      0,
    );
  });

  it("a blunder picks only among the moves the rules allow (rule 3: no pass while a monster card can go to rage)", () => {
    const position = JSON.parse(
      readFileSync(
        new URL(
          "../../../tools/bots/positions/rule3-monster-cards-to-rage.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as { record: GameRecord };
    const state = replayAll(position.record).at(-1) as GameState;
    const player = state.turnPlayer;
    const picks = (rules: number) =>
      Array.from({ length: 100 }, (_, i) => {
        const input = botInput(
          state,
          player,
          decklistsOf(position.record.decks),
          seededRng(`blunder-${i}`),
          { blunder: 1, uniformBlunder: 1, rules, iterations: 1 },
        );
        return decide(input).action.type;
      });
    expect(picks(1)).not.toContain("pass");
    expect(picks(0)).toContain("pass");
    // 200 decisions, each through the card rules (card rule 20's look for the counter included,
    // and since #531 and #538 invasions and the final counter too): 30 to 41 s on CI's
    // runners (timed out at 30 s on main at a4a2076 and on #550), so 90 s.
  }, 90_000);
});

describe("#189 rule 6: the prune only for a plain stat boost", () => {
  it("reads plain stat boosts from ability data: counter power in a fixed zone", () => {
    expect(statBoostZones(real("EBP02-061"))).toEqual([8]);
    expect(statBoostZones(real("ESD01-012"))).toEqual([8]);
    // KotM's zone condition is protection, Super-X's an [enter] trigger: no plain boost.
    expect(statBoostZones(real("EBP01-075"))).toEqual([]);
    expect(statBoostZones(real("ESD02-009"))).toEqual([]);
    expect(boostedZones(real("ESD02-009"))).toEqual([8]);
  });

  it("rule 6: a zone condition that isn't a stat boost keeps the prior, with no prune", () => {
    const { state, p1, p2 } = base();
    monster(state, p1, "EBP02-052");
    p1.hand.push(add(state, real("ESD02-009"), "P1"));
    // 8.2.1: a battle card's rank at most the opponent's monster zone; at 5 zone 8 isn't exposed.
    p2.monsterPosition = 5;
    const r = rulesFor(state);
    const plays = r.actions.filter((a) => a.type === "playBattle") as Extract<
      Action,
      { type: "playBattle" }
    >[];
    expect(plays.some((a) => a.zone === 8)).toBe(true);
    for (const a of plays) {
      expect(r.verdict.dead.has(r.key(a))).toBe(false);
      expect(r.verdict.bonus.get(r.key(a))).toBe(
        a.zone === 8 ? RULE_BONUS : undefined,
      );
    }
  });
});

describe("#189 copies and the concede guard", () => {
  const twoCopies = () => {
    const { state, p1 } = base();
    monster(state, p1, "EBP02-052");
    // Two SpaceGodzilla EBP02-056: one is held (rule 2, one per rank), the other is a spare.
    const a = add(state, real("EBP02-056"), "P1");
    const b = add(state, real("EBP02-056"), "P1");
    p1.hand.push(a, b);
    const held = heldCards(state, p1);
    expect(held.size).toBe(1);
    const [heldCard, spare] = held.has(a.instanceId) ? [a, b] : [b, a];
    return { state, heldCard, spare };
  };

  it("rule 2 (8.4.1): the copies share a key, so it stays; only the held copy's action is ruled out", () => {
    const { state, heldCard, spare } = twoCopies();
    const actions = getLegalActions(state, "P1");
    const key = (x: Action) => actionKey(state, x);
    const { dead, killed } = applyRules(state, actions, "P1", key);
    const rage = (id: string) =>
      actions.find(
        (x) => x.type === "gainRage" && x.cardInstanceId === id,
      ) as Action;
    expect(dead.has(key(rage(spare.instanceId)))).toBe(false);
    expect(killed.has(rage(heldCard.instanceId))).toBe(true);
    expect(killed.has(rage(spare.instanceId))).toBe(false);
    // Rule 3: a spare monster card can go to rage, so no pass.
    expect(
      actions.filter((x) => x.type === "pass").every((x) => dead.has(key(x))),
    ).toBe(true);
  });

  it("the search and a blunder spend the spare copy, never the held one", () => {
    // A real game with the made-up SpaceGodzilla deck (tools/bots/positions/decks), so the
    // determinization knows every card: two EBP02-056 move from the deck to the hand.
    const madeUp = parseDeckList(
      readFileSync(
        new URL(
          "../../../tools/bots/positions/decks/made-up-spaceg.txt",
          import.meta.url,
        ),
        "utf8",
      ),
    ).decks[0];
    if (!madeUp) throw new Error("made-up-spaceg.txt");
    const decks: [PlayerSetup, PlayerSetup] = [
      { id: "P1", monsterDeck: madeUp.monsterDeck, mainDeck: madeUp.mainDeck },
      DECKS[1],
    ];
    let state = advanceToDecision(startGame({ seed: "copies", decks }));
    while (
      state.turnPlayer !== "P1" ||
      state.pendingChoice ||
      state.step !== "7.3.2"
    ) {
      const who = state.pendingChoice?.player ?? state.turnPlayer;
      const legal = getLegalActions(state, who).filter(
        (x) => x.type !== "concede",
      );
      const pass = legal.find((x) => x.type === "pass");
      state = advanceToDecision(
        applyAction(state, pass ?? (legal[0] as Action)),
      );
    }
    const p1 = state.players.find((x) => x.id === "P1") as PlayerState;
    p1.deck.push(...p1.hand);
    p1.hand = [];
    for (let n = 0; n < 2; n++) {
      const i = p1.deck.findIndex(
        (c) => state.cards[c.cardId]?.deckCardNumber === "EBP02-056",
      );
      p1.hand.push(...p1.deck.splice(i, 1));
    }
    const held = heldCards(state, p1);
    expect(held.size).toBe(1);
    for (const settings of [
      { iterations: 40 },
      { blunder: 1, uniformBlunder: 1 },
    ])
      for (let i = 0; i < 12; i++) {
        const input = botInput(
          state,
          "P1",
          decklistsOf(decks),
          seededRng(`copies-${i}`),
          // The hold itself: `rageHoldLoose` (on by default since Dec 10) frees it under 2 rage.
          { ...settings, rules: 1, temperature: 0.1, rageHoldLoose: 0 },
        );
        const action = decide(input).action;
        expect(
          action.type === "gainRage" && held.has(action.cardInstanceId),
        ).toBe(false);
      }
  });

  it("conceding doesn't count as the action a prune must leave", () => {
    const { state, p1 } = base();
    monster(state, p1, "EBP02-052");
    // A held card and God of Destruction's Counterattack without the counter (7.4.3): both ruled out.
    p1.hand.push(add(state, real("EBP02-054"), "P1"));
    p1.hand.push(add(state, real("EBP02-072"), "P1"));
    const legal = getLegalActions(state, "P1");
    const actions = legal.filter(
      (x) =>
        x.type === "concede" ||
        x.type === "gainRage" ||
        x.type === "activateStrategy",
    );
    expect(actions.some((x) => x.type === "concede")).toBe(true);
    const verdict = applyRules(state, actions, "P1", (x) =>
      actionKey(state, x),
    );
    expect(verdict.dead.size).toBe(0);
    expect(verdict.killed.size).toBe(0);
  });
});

describe("#195: counter Gigan (2004) out of rank 1", () => {
  it("reads the counter offer from ability data: only Gigan (2004) EBP04-027's opponent-counter", () => {
    expect(counterOffer("EBP04-027#opponent-counter")).toBe(true);
    expect(counterOffer("EBP04-027#main-counter")).toBe(false);
    expect(counterOffer(null)).toBe(false);
  });

  it("at the start of our main phase, Gigan's offer is taken (no decline), paid with the card that has no legal play", () => {
    const { state: start, p1, p2 } = base();
    // The opponent's rank 1 Gigan (2004) in zone 3, as in a tester's game (decisions 8 and 47).
    p2.invadingMonsterZone = [add(start, real("EBP04-027"), "P2")];
    p2.monsterPosition = 3;
    // Two invasion icon 2 cards: Mothra (Imago) (1992), rank 5, can't be played with their monster
    // in zone 3 (8.2.1); Gorosaurus, rank 2, can.
    const mothra = add(start, real("ESD02-010"), "P1");
    const gorosaurus = add(start, real("EBP01-067"), "P1");
    p1.hand.push(mothra, gorosaurus);
    let state = start;
    for (let n = 0; n < 60; n++) {
      const choice = state.pendingChoice;
      if (
        choice?.player === "P1" &&
        choice.options.some((o) => counterOffer(o.abilityId))
      )
        break;
      const who = choice?.player ?? state.turnPlayer;
      const legal = getLegalActions(state, who).filter(
        (a) => a.type !== "concede",
      );
      // Decline every optional cost and pass, so Gigan's own counter (main-counter) isn't paid.
      const next =
        legal.find((a) => a.type === "pass") ??
        legal.find(
          (a) => a.type === "choose" && ["done", "no"].includes(a.optionId),
        ) ??
        (legal[0] as Action);
      state = advanceToDecision(applyAction(state, next));
    }
    const choice = state.pendingChoice;
    expect(choice?.player).toBe("P1");
    const actions = getLegalActions(state, "P1").filter(
      (a) => a.type !== "concede",
    );
    const key = (a: Action) => actionKey(state, a);
    const { dead } = applyRules(state, actions, "P1", key);
    const option = (id: string) =>
      actions.find((a) => a.type === "choose" && a.optionId === id) as Action;
    expect(option("done")).toBeDefined();
    expect(dead.has(key(option("done")))).toBe(true);
    expect(dead.has(key(option(mothra.instanceId)))).toBe(false);
    expect(dead.has(key(option(gorosaurus.instanceId)))).toBe(true);
  });
});

describe("play rule 1, every turn (Nov 18 decision, `stackEveryTurn`)", () => {
  // A rank 1 Godzilla (2023) ESD01-001 with no text on top, a second copy in hand.
  const PLAIN = "ESD01-001";
  const setup = () => {
    const { state, p1 } = base();
    p1.monsterDeck = [];
    p1.invadingMonsterZone = [];
    monster(state, p1, PLAIN);
    p1.hand.push(add(state, real(PLAIN), "P1"));
    const actions = getLegalActions(state, "P1").filter(
      (a) => a.type !== "concede",
    );
    const key = (a: Action) => actionKey(state, a);
    const stack = actions.find((a) => a.type === "playMonster") as Action;
    return { state, actions, key, stack };
  };

  it("a same-rank stack is favored every turn, even when no card wants a bigger stack (8.5.1)", () => {
    const { state, actions, key, stack } = setup();
    expect(stack).toBeDefined();
    const on = applyRules(state, actions, "P1", key);
    expect(on.bonus.get(key(stack))).toBe(RULE_BONUS);
    const off = applyRules(state, actions, "P1", key, true, undefined, {
      stackEveryTurn: false,
    });
    expect(off.bonus.has(key(stack))).toBe(false);
  });

  it("not in a deck with GAM EBP01-073: it discards toward GAM's 8 or more instead", () => {
    const { state, actions, key, stack } = setup();
    const gam = applyRules(state, actions, "P1", key, true, undefined, {
      gam: true,
    });
    expect(gam.bonus.has(key(stack))).toBe(false);
  });
});

describe("play rule 3, rage or stack (Nov 19 decision, `rageOrStack`)", () => {
  const legal = (state: GameState) =>
    getLegalActions(state, "P1").filter((a) => a.type !== "concede");
  const never = { rageStopsCounter: () => false };

  it("no pass while a stack is legal (8.5.1), even with the stacking card held by rule 2", () => {
    const { state, p1 } = base();
    monster(state, p1, "EBP02-052");
    p1.hand.push(add(state, real("EBP02-052"), "P1"));
    const actions = legal(state);
    const key = (a: Action) => actionKey(state, a);
    const pass = actions.find((a) => a.type === "pass") as Action;
    expect(actions.some((a) => a.type === "playMonster")).toBe(true);
    // The old form: the held card can't go to rage, so passing stays.
    expect(applyRules(state, actions, "P1", key).dead.has(key(pass))).toBe(
      false,
    );
    const now = applyRules(state, actions, "P1", key, true, undefined, {
      rageOrStack: never,
    });
    expect(now.dead.has(key(pass))).toBe(true);
  });

  it("the card exactly one rank up with its own ability and a shared trait is the one kept", () => {
    const { state, p1 } = base();
    monster(state, p1, "EBP02-052");
    const two = add(state, real("EBP02-053"), "P1");
    const three = add(state, real("EBP02-054"), "P1");
    p1.hand.push(three, two);
    expect(oneRankUp(state, p1, new Set())?.instanceId).toBe(two.instanceId);
    // Already held by rule 2: rule 3 keeps nothing more.
    expect(oneRankUp(state, p1, new Set([two.instanceId]))).toBeUndefined();
  });

  it("one more rage that stops the opponent's counter next turn is taken", () => {
    const { state, p1, p2 } = base();
    monster(state, p1, "ESD01-001");
    const card = add(state, real("ESD01-001"), "P1");
    p1.hand.push(card);
    // The opponent: no cards to draw into a counter, a board just at your threat.
    p2.hand = [];
    p2.deck = Array.from({ length: 10 }, () =>
      add(state, real("ESD01-001"), "P2"),
    );
    for (const z of [1, 2, 3, 4, 5, 6, 7, 8] as const) p2.zones[z] = [];
    p2.zones[1] = [[add(state, real("ESD01-012"), "P2")]];
    const power = counterPowerOf(state, p2);
    p1.rage = 0;
    while (getThreat(state, "P1") + 5000 <= power) p1.rage++;
    expect(power).toBeGreaterThanOrEqual(getThreat(state, "P1"));
    const rage = legal(state).find(
      (a) => a.type === "gainRage" && a.cardInstanceId === card.instanceId,
    ) as Action;
    expect(rageStopsCounter([state], rage, "P1")).toBe(true);
    // An empty board: they can't make the counter anyway, so the rage changes nothing.
    p2.zones[1] = [];
    expect(rageStopsCounter([state], rage, "P1")).toBe(false);
  });
});

describe("play rule 2, looser for rage (Paul, Dec 6, `rageHoldLoose`)", () => {
  const setup = (rage: number) => {
    const { state, p1 } = base();
    monster(state, p1, "EBP02-052");
    const held = add(state, real("EBP02-054"), "P1");
    p1.hand.push(held);
    p1.rage = rage;
    const actions = getLegalActions(state, "P1").filter(
      (a) => a.type !== "concede",
    );
    const key = (a: Action) => actionKey(state, a);
    const rage8 = actions.find(
      (a) => a.type === "gainRage" && a.cardInstanceId === held.instanceId,
    ) as Action;
    return { state, actions, key, rage8 };
  };

  it("on, a held card can go to rage (8.4.1) while your rage is under 2", () => {
    const { state, actions, key, rage8 } = setup(1);
    expect(rage8).toBeDefined();
    const on = applyRules(state, actions, "P1", key, true, undefined, {
      rageHoldLoose: true,
    });
    expect(on.killed.has(rage8)).toBe(false);
    const off = applyRules(state, actions, "P1", key);
    expect(off.killed.has(rage8)).toBe(true);
  });

  it("on, the hold stays once your rage is 2", () => {
    const { state, actions, key, rage8 } = setup(2);
    const on = applyRules(state, actions, "P1", key, true, undefined, {
      rageHoldLoose: true,
    });
    expect(on.killed.has(rage8)).toBe(true);
  });
});

describe("play rule 3, stack first (R-85 #665; Paul, Dec 14, `stackFirst`)", () => {
  // A rank 1 Godzilla (2023) ESD01-001 on top, a second copy in hand: it can be stacked (8.5.1) or
  // discarded for rage (8.4.1); stacking gives the same rage (8.5.1.1).
  const PLAIN = "ESD01-001";
  const setup = (monstersInDiscard: number) => {
    const { state, p1 } = base();
    p1.monsterDeck = [];
    p1.invadingMonsterZone = [];
    monster(state, p1, PLAIN);
    p1.hand.push(add(state, real(PLAIN), "P1"));
    p1.discard = Array.from({ length: monstersInDiscard }, () =>
      add(state, real(PLAIN), "P1"),
    );
    const actions = getLegalActions(state, "P1").filter(
      (a) => a.type !== "concede",
    );
    const key = (a: Action) => actionKey(state, a);
    const rage = actions.find((a) => a.type === "gainRage") as Action;
    const stack = actions.find((a) => a.type === "playMonster") as Action;
    return { state, actions, key, rage, stack };
  };

  it("a monster card that can be stacked now isn't discarded for rage; the stack stays", () => {
    const { state, actions, key, rage, stack } = setup(0);
    expect(rage).toBeDefined();
    expect(stack).toBeDefined();
    const on = applyRules(state, actions, "P1", key, true, undefined, {
      stackFirst: true,
    });
    expect(on.dead.has(key(rage))).toBe(true);
    expect(on.dead.has(key(stack))).toBe(false);
    // Off, the rage discard stays a choice.
    const off = applyRules(state, actions, "P1", key, true, undefined, {
      stackFirst: false,
    });
    expect(off.dead.has(key(rage))).toBe(false);
  });

  it("a GAM deck keeps its rage discards until its discard pile holds GAM's 8 monster cards (the KG guide's early rage); then it stacks first too", () => {
    expect(GAM_MONSTERS).toBe(8);
    const early = setup(3);
    expect(stackFirstRage(early.state, early.actions, "P1", true).size).toBe(0);
    expect(
      stackFirstRage(early.state, early.actions, "P1", false).has(early.rage),
    ).toBe(true);
    const fed = setup(GAM_MONSTERS);
    expect(
      stackFirstRage(fed.state, fed.actions, "P1", true).has(fed.rage),
    ).toBe(true);
  });

  it("`stackFirstGam` on (the default) stacks first in a GAM deck from turn 1; off brings back the GAM exception (8.5.1.1)", () => {
    const { state, actions, key, rage, stack } = setup(0);
    const on = applyRules(state, actions, "P1", key, true, undefined, {
      stackFirst: true,
      gam: true,
      stackFirstGam: true,
    });
    expect(on.dead.has(key(rage))).toBe(true);
    expect(on.dead.has(key(stack))).toBe(false);
    const off = applyRules(state, actions, "P1", key, true, undefined, {
      stackFirst: true,
      gam: true,
      stackFirstGam: false,
    });
    expect(off.dead.has(key(rage))).toBe(false);
  });
});

describe("play rule 8, Heat Ray holds while the invasion can't win (R-89 #672, `heatRayHold`)", () => {
  // Heat Ray ESD01-016: placed in a strategy zone, destroys the opponent's battle cards in your
  // monster's column (4.4.5.4).
  const HEAT_RAY = "ESD01-016";
  const setup = (at: number) => {
    const { state, p1 } = base();
    p1.monsterPosition = at as typeof p1.monsterPosition;
    p1.hand = [add(state, real(HEAT_RAY), "P1")];
    const actions = getLegalActions(state, "P1").filter(
      (a) => a.type !== "concede",
    );
    const key = (a: Action) => actionKey(state, a);
    const ray = actions.find((a) => a.type === "activateStrategy") as Action;
    return { state, p1, actions, key, ray };
  };

  it("Heat Ray is a column clearer; a card with another effect isn't", () => {
    const { state, p1 } = setup(2);
    expect(columnClearer(state.cards[p1.hand[0]!.cardId])).toBe(true);
    expect(
      columnClearer(state.cards[add(state, real("EBP03-079"), "P1").cardId]),
    ).toBe(false);
  });

  it("while this turn's invasion can't win, playing Heat Ray gets a prior penalty; off, none (5.13.1.1.2)", () => {
    const { state, p1, actions, key, ray } = setup(2);
    expect(ray).toBeDefined();
    expect(invasionCanWinNow(state, p1)).toBe(false);
    const on = applyRules(state, actions, "P1", key, true, undefined, {
      heatRayHold: true,
    });
    expect(on.bonus.get(key(ray))).toBe(HEAT_RAY_PENALTY);
    expect(HEAT_RAY_PENALTY).toBeLessThan(0);
    const off = applyRules(state, actions, "P1", key, true, undefined, {
      heatRayHold: false,
    });
    expect(off.bonus.has(key(ray))).toBe(false);
  });
});

describe("play rule 9, battle cards placed by their job (R-90 #673, `placeByJob`)", () => {
  // Dorat EBP02-058 has [revenge]; King Ghidorah (1964) EBP02-066 doesn't; Mecha-King Ghidorah
  // EBP02-068 is a column card (in the opponent's monster's column, they cannot invade).
  const DORAT = "EBP02-058";
  const KG64 = "EBP02-066";
  const MKG = "EBP02-068";
  const play = (
    state: GameState,
    p1: PlayerState,
    number: string,
    zone: number,
  ) => {
    const card = add(state, real(number), "P1");
    p1.hand.push(card);
    return {
      type: "playBattle",
      player: "P1",
      cardInstanceId: card.instanceId,
      zone,
    } as Action;
  };
  const verdictOf = (state: GameState, actions: Action[], on: boolean) => {
    const key = (a: Action) => actionKey(state, a);
    return {
      key,
      v: applyRules(state, actions, "P1", key, true, undefined, {
        placeByJob: on,
      }),
    };
  };

  it("the crush zones are the zones an invasion reaches and the zone behind (11.3.3, 5.15.1.1, 4.4.5.1)", () => {
    const { state, p1 } = base();
    p1.monsterPosition = 7;
    expect([...crushZones(state, p1)]).toEqual([4]);
    p1.monsterPosition = 3;
    expect([...crushZones(state, p1)].sort()).toEqual([4]);
  });

  it("a [revenge] card is favored in a crush zone, another battle card leaned against there; off, neither", () => {
    const { state, p1 } = base();
    p1.monsterPosition = 7;
    const dorat = play(state, p1, DORAT, 4);
    const keeper = play(state, p1, KG64, 4);
    const { key, v } = verdictOf(state, [dorat, keeper], true);
    expect(v.bonus.get(key(dorat))).toBeGreaterThan(0);
    expect(v.bonus.get(key(keeper))).toBeLessThan(0);
    const off = verdictOf(state, [dorat, keeper], false);
    expect(off.v.bonus.has(off.key(dorat))).toBe(false);
    expect(off.v.bonus.has(off.key(keeper))).toBe(false);
  });

  it("a battle card onto one of yours that doesn't come back is leaned against (the overload destroys it, 11.5.1)", () => {
    const { state, p1 } = base();
    p1.monsterPosition = 2;
    p1.zones[6] = [[add(state, real(KG64), "P1")]];
    const onto = play(state, p1, DORAT, 6);
    const { key, v } = verdictOf(state, [onto], true);
    expect(v.bonus.get(key(onto))).toBeLessThan(0);
  });

  it("against an invasion that can win, a second column card is favored in zone 3 behind the zone 8 one (4.4.5.4, 5.13.1.1.2)", () => {
    const { state, p1, p2 } = base();
    p1.monsterPosition = 2;
    p2.monsterPosition = 8;
    p1.zones[8] = [[add(state, real(MKG), "P1")]];
    const behindIt = play(state, p1, MKG, 3);
    const { key, v } = verdictOf(state, [behindIt], true);
    expect(v.bonus.get(key(behindIt))).toBeGreaterThan(0);
  });
});

describe("R-87 (#670, `stackFirstSameName`): stack first's exception for a same-name feeder", () => {
  // King Ghidorah (1965) EBP02-046: [enter] places the same-name cards from your discard pile
  // under it (+3,000 threat each). King Ghidorah (1964) EBP02-066 doesn't.
  const KG65 = "EBP02-046";

  it("King Ghidorah (1965) feeds from the discard pile; King Ghidorah (1964) doesn't", () => {
    expect(feedsFromDiscard(real(KG65))).toBe(true);
    expect(feedsFromDiscard(real("EBP02-066"))).toBe(false);
  });

  it("with another copy in hand, its rage discard stays when the switch is on; off, stack first removes it (8.4.1, 8.5.1.1)", () => {
    const { state, p1 } = base();
    const one = add(state, real(KG65), "P1");
    const two = add(state, real(KG65), "P1");
    p1.hand = [one, two];
    const rage = {
      type: "gainRage",
      player: "P1",
      cardInstanceId: one.instanceId,
    } as Action;
    const stack = {
      type: "playMonster",
      player: "P1",
      cardInstanceId: one.instanceId,
    } as Action;
    const actions = [rage, stack];
    expect(stackFirstRage(state, actions, "P1", false, true).has(rage)).toBe(
      false,
    );
    expect(stackFirstRage(state, actions, "P1", false, false).has(rage)).toBe(
      true,
    );
    // The last copy in hand: stack first again.
    p1.hand = [one];
    expect(stackFirstRage(state, actions, "P1", false, true).has(rage)).toBe(
      true,
    );
  });
});
