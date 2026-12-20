// Card stats (Paul, Dec 19): what happened to every main-deck card copy in one recorded game. It
// replays the record and reads each player's hand between actions; nothing here changes how the
// bot plays. `cardStatsReport.ts` turns many games' events into per-card lift and dead rates.
//
// A card that changes area is a new object with a new instance id (4.1.4), so copies can't be
// followed by id. They're followed by count instead: each card number's copies in a player's hand.
// When the count rises, a not-yet-seen copy of that card arrives (first in, first out); when it
// falls, the oldest copy in hand leaves, by the action that named that card or by an effect.
import {
  advanceToDecision,
  applyAction,
  type Action,
  type GameRecord,
  type GameState,
  type PlayerId,
  startGame,
} from "@gojisim/engine";

/** How a copy left its owner's hand: the main-phase action that took it, or an effect. */
export type CopyExit =
  | "playBattle"
  | "playMonster"
  | "activateStrategy"
  | "gainRage"
  | "invade"
  | "effect";

export interface CopyEvents {
  /** Its deck card number (a parallel counts as its base card). */
  card: string;
  owner: PlayerId;
  /** In the owner's hand when the game's first decision came up. */
  opening: boolean;
  /**
   * The owner's own turn number when it reached the hand (0 = the opening hand, 1 = their first
   * turn; a card that arrives in the opponent's turn counts as the owner's last started turn);
   * `null` if it never did.
   */
  drawnTurn: number | null;
  /** How and on which of the owner's turns it first left the hand; `null` if it never did. */
  exit: { kind: CopyExit; turn: number } | null;
  /** The owner's end phases it spent in hand. */
  endPhasesHeld: number;
}

export interface GameCardStats {
  /** The winner, or `null` for a draw or an unfinished game. */
  winner: PlayerId | null;
  /** How many turns each player started. */
  turns: Record<string, number>;
  /** Each main-deck copy's first visit to the hand (or none): what the stats count. */
  copies: CopyEvents[];
  /**
   * Later visits: a copy that came back to the hand after leaving it (a reshuffled deck, an
   * effect that returns cards). Followed so the hand stays in step, but not counted in the stats.
   */
  returns: CopyEvents[];
}

const EXIT_ACTIONS = new Set<string>([
  "playBattle",
  "playMonster",
  "activateStrategy",
  "gainRage",
  "invade",
]);

/** Each card number's count in a player's hand. */
function handCounts(state: GameState, id: PlayerId): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of state.players.find((p) => p.id === id)!.hand) {
    const card = state.cards[c.cardId]?.deckCardNumber;
    if (card) counts.set(card, (counts.get(card) ?? 0) + 1);
  }
  return counts;
}

/** The card number an action takes from the mover's hand, if it names one. */
function cardTaken(state: GameState, action: Action): string | null {
  if (!EXIT_ACTIONS.has(action.type)) return null;
  const id = (action as { cardInstanceId?: unknown }).cardInstanceId;
  if (typeof id !== "string") return null;
  const mover = state.players.find((p) =>
    p.hand.some((c) => c.instanceId === id),
  );
  const inst = mover?.hand.find((c) => c.instanceId === id);
  return inst ? (state.cards[inst.cardId]?.deckCardNumber ?? null) : null;
}

export function cardStatsOf(record: GameRecord): GameCardStats {
  let state = advanceToDecision(startGame(record));
  const ids = state.players.map((p) => p.id);
  // Every main-deck copy: at the first decision they're all in the deck or the hand (6.3); the
  // monster deck's cards are elsewhere and are left out.
  const unseen = new Map<string, Map<string, CopyEvents[]>>();
  const inHand = new Map<string, Map<string, CopyEvents[]>>();
  const copies: CopyEvents[] = [];
  const returns: CopyEvents[] = [];
  for (const p of state.players) {
    const pool = new Map<string, CopyEvents[]>();
    for (const c of [...p.deck, ...p.hand]) {
      const card = state.cards[c.cardId]?.deckCardNumber;
      if (!card) continue;
      const e: CopyEvents = {
        card,
        owner: p.id,
        opening: false,
        drawnTurn: null,
        exit: null,
        endPhasesHeld: 0,
      };
      copies.push(e);
      pool.set(card, [...(pool.get(card) ?? []), e]);
    }
    unseen.set(p.id, pool);
    inHand.set(p.id, new Map());
  }

  const ownTurns: Record<string, number> = Object.fromEntries(
    ids.map((id) => [id, 0]),
  );
  let turn = state.turn;
  let turnPlayer = state.turnPlayer;
  ownTurns[turnPlayer] = 1;

  /** Brings the tracked hand of `id` in line with the state's, after `taken` left by `kind`. */
  const sync = (
    id: PlayerId,
    opening: boolean,
    taken: string | null,
    kind: CopyExit | null,
  ) => {
    const now = handCounts(state, id);
    const held = inHand.get(id)!;
    const cards = new Set([...now.keys(), ...held.keys()]);
    for (const card of cards) {
      const list = held.get(card) ?? [];
      const want = now.get(card) ?? 0;
      while (list.length > want) {
        const e = list.shift()!;
        if (e.exit === null)
          e.exit = {
            kind: card === taken && kind !== null ? kind : "effect",
            turn: ownTurns[id] ?? 0,
          };
        // Only one copy leaves by the named action; any others left by an effect.
        if (card === taken) taken = null;
      }
      while (list.length < want) {
        const pool = unseen.get(id)!.get(card) ?? [];
        const fresh = pool.shift();
        const e: CopyEvents = fresh ?? {
          card,
          owner: id,
          opening: false,
          drawnTurn: null,
          exit: null,
          endPhasesHeld: 0,
        };
        if (!fresh) returns.push(e);
        e.opening = opening && fresh !== undefined;
        e.drawnTurn = opening ? 0 : (ownTurns[id] ?? 0);
        list.push(e);
      }
      held.set(card, list);
    }
  };

  for (const id of ids) sync(id, true, null, null);

  for (const action of record.actions) {
    const mover = state.turnPlayer;
    const taken = cardTaken(state, action);
    const kind = taken ? (action.type as CopyExit) : null;
    state = advanceToDecision(applyAction(state, action));
    // A new turn: the player whose turn ended held what was in hand through its end phase (the
    // tracked hand is still the one from before this action). Then the new turn starts, so the
    // cards it draws count as drawn on it.
    if (state.turn !== turn) {
      for (const list of inHand.get(turnPlayer)!.values())
        for (const e of list) e.endPhasesHeld++;
      turn = state.turn;
      turnPlayer = state.turnPlayer;
      ownTurns[turnPlayer] = (ownTurns[turnPlayer] ?? 0) + 1;
    }
    for (const id of ids)
      sync(id, false, id === mover ? taken : null, id === mover ? kind : null);
  }
  return {
    winner: state.result?.winner ?? null,
    turns: ownTurns,
    copies,
    returns,
  };
}
