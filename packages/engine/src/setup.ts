import type { Card } from "@gojisim/cards";
import { freezeShared } from "./freeze";
import { startZoneOf } from "./interpreter";
import { normalizeSeed, randomInt, shuffleInPlace } from "./rng";
import { appendLog, drawCards, moved, newInstance } from "./state";
import type {
  CardInstance,
  FirstPick,
  GameState,
  PlayerId,
  PlayerState,
  ZoneNumber,
} from "./types";

export interface PlayerSetup {
  id: PlayerId;
  /** Deck validation is out of scope here (M8); the decks are used as given. */
  monsterDeck: Card[];
  mainDeck: Card[];
}

export interface CreateGameOptions {
  seed: number | string;
  players: [PlayerSetup, PlayerSetup];
  /** Players who confirm every target pick, even a single legal target (M5d). */
  confirmSingleTarget?: PlayerId[];
  /** Players who confirm every single-option choice (M5e, `GameState.confirmSingleOption`). */
  confirmSingleOption?: PlayerId[];
  /** Players who choose the order an "evolve all" evolves in (`GameState.chooseEvolveOrder`). */
  chooseEvolveOrder?: PlayerId[];
  /**
   * The First / Second pick (M5e). Without it the first player is picked at random, as before;
   * both use the same single RNG draw, so the rest of the game's random stream is unchanged.
   */
  firstPick?: FirstPick;
}

export const STARTING_HAND_SIZE = 5;
export const STARTING_ZONE: ZoneNumber = 1;

function emptyPlayer(id: PlayerId): PlayerState {
  return {
    id,
    zones: { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [], 8: [] },
    strategyZones: [[], []],
    monsterDeck: [],
    invadingMonsterZone: [],
    monsterPosition: null,
    deck: [],
    hand: [],
    discard: [],
    rage: 0,
  };
}

/** Creates a game and runs setup steps 6.3.1.1 to 6.3.1.7 in order, logging each step. */
export function createGame(options: CreateGameOptions): GameState {
  const [a, b] = options.players;
  if (options.players.length !== 2 || a.id === b.id) {
    throw new Error(
      "createGame needs exactly 2 players with different ids (1.1.1)",
    );
  }

  const cards: Record<string, Card> = {};
  for (const card of options.players.flatMap((p) => [
    ...p.monsterDeck,
    ...p.mainDeck,
  ])) {
    const known = cards[card.id];
    if (known && JSON.stringify(known) !== JSON.stringify(card)) {
      throw new Error(`Two different cards share id ${card.id}`);
    }
    cards[card.id] = card;
  }

  const seed = normalizeSeed(options.seed);
  const state: GameState = {
    version: 1,
    seed,
    rngState: seed,
    nextInstanceId: 1,
    nextTimestamp: 1,
    players: [emptyPlayer(a.id), emptyPlayer(b.id)],
    resolutionArea: [],
    firstPlayer: a.id,
    turn: 1,
    turnPlayer: a.id,
    phase: "start",
    step: "7.2.1",
    currentStep: "7.2.1",
    turnFlags: { invasionUsed: false, monsterPlayed: false },
    standby: [],
    continuousEffects: [],
    counterTotal: null,
    pendingChoice: null,
    checkTiming: null,
    resolution: null,
    revealed: [],
    timedTriggers: [],
    manualQueue: [],
    pendingLosses: [],
    nextChoiceId: 1,
    loopGuard: [],
    loop: null,
    result: null,
    // Shared between cloned states (decision 168): frozen under the guard.
    cards: freezeShared(cards),
    log: [],
  };
  if (options.confirmSingleTarget?.length)
    state.confirmSingleTarget = [...options.confirmSingleTarget];
  if (options.confirmSingleOption?.length)
    state.confirmSingleOption = [...options.confirmSingleOption];
  if (options.chooseEvolveOrder?.length)
    state.chooseEvolveOrder = [...options.chooseEvolveOrder];
  const setups = new Map(options.players.map((p) => [p.id, p]));
  const setupOf = (player: PlayerState) => setups.get(player.id) as PlayerSetup;

  // 6.3.1.1 Present decks. Validation happens before createGame (M8).
  for (const player of state.players) {
    const { monsterDeck, mainDeck } = setupOf(player);
    appendLog(state, "presentDecks", player.id, {
      rule: "6.3.1.1",
      monsterDeck: monsterDeck.length,
      mainDeck: mainDeck.length,
    });
  }

  // 6.3.1.2 Monster deck into the monster deck zone.
  for (const player of state.players) {
    player.monsterDeck = setupOf(player).monsterDeck.map((c) =>
      newInstance(state, c.id, player.id),
    );
    appendLog(state, "placeMonsterDeck", player.id, {
      rule: "6.3.1.2",
      count: player.monsterDeck.length,
    });
  }

  // 6.3.1.3 Shuffle the main deck into the deck area.
  for (const player of state.players) {
    player.deck = setupOf(player).mainDeck.map((c) =>
      newInstance(state, c.id, player.id),
    );
    shuffleInPlace(state, player.deck);
    appendLog(state, "shuffleDeck", player.id, {
      rule: "6.3.1.3",
      count: player.deck.length,
    });
  }

  // 6.3.1.4 The first player, decided in a random manner. One RNG draw either picks a player, or
  // shuffles the two face-down First / Second cards: `firstCard` is the one that reads First.
  const draw = randomInt(state, 2);
  const pick = options.firstPick;
  if (pick && !setups.has(pick.player))
    throw new Error(`First pick by unknown player ${pick.player}`);
  const first = pick
    ? (state.players.find((p) =>
        pick.card === draw ? p.id === pick.player : p.id !== pick.player,
      ) as PlayerState)
    : (state.players[draw] as PlayerState);
  state.firstPlayer = first.id;
  state.turnPlayer = first.id;
  appendLog(
    state,
    "chooseFirstPlayer",
    first.id,
    pick
      ? {
          rule: "6.3.1.4",
          pickedBy: pick.player,
          card: pick.card,
          firstCard: draw,
        }
      : { rule: "6.3.1.4" },
  );

  // 6.3.1.5 Draw the top 5 cards.
  for (const player of state.players) {
    const count = drawCards(state, player, STARTING_HAND_SIZE);
    appendLog(state, "draw", player.id, { rule: "6.3.1.5", count });
  }

  // 6.3.1.6 The rank I monster becomes the invading monster in zone 1 (6.3.1.6.1).
  for (const player of state.players) {
    const index = player.monsterDeck.findIndex((c) => {
      const card = state.cards[c.cardId];
      return card?.type === "Monster" && card.rank === 1;
    });
    if (index < 0)
      throw new Error(
        `Player ${player.id} has no rank I monster card (6.3.1.6)`,
      );
    const [rankOne] = player.monsterDeck.splice(index, 1) as [CardInstance];
    const monster = moved(state, rankOne);
    // K3: a card can start somewhere else (EBP02-024 Biollante Rose Form: zone 5, Q31). It is
    // placed, not played, so no [enter] (decision 127).
    const zone = startZoneOf(state, monster) ?? STARTING_ZONE;
    player.invadingMonsterZone = [monster];
    player.monsterPosition = zone;
    appendLog(state, "setInvadingMonster", player.id, {
      rule: "6.3.1.6",
      instanceId: monster.instanceId,
      cardId: monster.cardId,
      zone,
    });
  }

  // 6.3.1.7 Rage 0.
  for (const player of state.players) {
    player.rage = 0;
    appendLog(state, "setRage", player.id, { rule: "6.3.1.7", rage: 0 });
  }

  return state;
}
