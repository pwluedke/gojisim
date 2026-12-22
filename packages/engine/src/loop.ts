import { appendLog } from "./state";
import type { CardInstance, GameState } from "./types";
import { ZONE_NUMBERS } from "./types";

/**
 * Automatic steps (engine steps and ability resolutions) allowed in one turn without a player
 * choice. Past this the loop can't be stopped either, even if no state repeats exactly.
 */
export const LOOP_STEP_LIMIT = 2000;

/** How a loop was detected. */
export interface LoopInfo {
  /** `repeatedState`: the same state came back (13.1.1). `stepLimit`: LOOP_STEP_LIMIT reached. */
  kind: "repeatedState" | "stepLimit";
  turn: number;
  step: GameState["step"];
  /** Canonical state hash at detection. */
  hash: string;
  /** Log sequence number of the `infiniteLoop` entry. */
  seq: number;
}

const card = (c: CardInstance) =>
  c.statuses?.length ? [c.cardId, c.statuses] : c.cardId;

/**
 * The game state with engine bookkeeping removed: no log, counters, timestamps, RNG state or
 * instance ids (which are re-issued on every move, 4.1.4). Two states with the same canonical
 * form are "completely identical" for 13.1.1.2.
 */
export function canonicalState(state: GameState): unknown {
  return {
    turn: state.turn,
    turnPlayer: state.turnPlayer,
    phase: state.phase,
    step: state.step,
    turnFlags: state.turnFlags,
    counterTotal: state.counterTotal,
    players: state.players.map((p) => ({
      id: p.id,
      rage: p.rage,
      position: p.monsterPosition,
      zones: ZONE_NUMBERS.map((z) =>
        p.zones[z].map((stack) => stack.map(card)),
      ),
      strategy: p.strategyZones.map((zone) =>
        zone.map((s) => [card(s.card), s.placedOnTurn]),
      ),
      monster: p.invadingMonsterZone.map(card),
      monsterDeck: p.monsterDeck.map(card).sort(),
      deck: p.deck.map(card),
      hand: p.hand.map(card).sort(),
      discard: p.discard.map(card).sort(),
    })),
    resolution: state.resolutionArea.map(card),
    standby: state.standby.map((a) => [a.abilityId, a.sourceCardId, a.master]),
    timed: state.timedTriggers.map((t) => [
      t.kind,
      t.sourceCardId,
      t.master,
      ...(t.kind === "delayed" ? [t.abilityId] : []),
    ]),
    effects: state.continuousEffects.map((e) => [
      e.effectId,
      e.duration,
      // Q11 counts and links (EBP04-089, EBP04-067) are part of the position.
      e.counter?.count ?? null,
      e.link?.cards.map((c) => [c.player, c.zone]) ?? null,
    ]),
    choice: state.pendingChoice && [
      state.pendingChoice.player,
      state.pendingChoice.kind,
      state.pendingChoice.options.map((o) => o.cardId),
    ],
    result: state.result,
  };
}

/**
 * Hash of `canonicalState`, built without it (speed round 4, Dec 18): the same fields in the same
 * order go straight into cyrb53, with a separator after each and every list's length first, so two
 * states hash alike exactly when their canonical forms are equal (bar a 53-bit collision). It was
 * the canonical object plus its JSON text, 7% of a Hard search; the hash strings differ from the
 * old ones, and nothing keeps them across versions.
 */
export function stateHash(state: GameState): string {
  const h = new Hasher();
  h.num(state.turn);
  h.str(state.turnPlayer);
  h.str(state.phase);
  h.str(state.step);
  h.str(JSON.stringify(state.turnFlags ?? null));
  h.str(JSON.stringify(state.counterTotal ?? null));
  h.num(state.players.length);
  for (const p of state.players) {
    h.str(p.id);
    h.num(p.rage);
    h.str(String(p.monsterPosition));
    for (const z of ZONE_NUMBERS) {
      h.num(p.zones[z].length);
      for (const stack of p.zones[z]) h.cards(stack);
    }
    h.num(p.strategyZones.length);
    for (const zone of p.strategyZones) {
      h.num(zone.length);
      for (const s of zone) {
        h.card(s.card);
        h.num(s.placedOnTurn);
      }
    }
    h.cards(p.invadingMonsterZone);
    h.sortedCards(p.monsterDeck);
    h.cards(p.deck);
    h.sortedCards(p.hand);
    h.sortedCards(p.discard);
  }
  h.cards(state.resolutionArea);
  h.num(state.standby.length);
  for (const a of state.standby) {
    h.str(a.abilityId);
    h.num(a.sourceCardId);
    h.str(a.master);
  }
  h.num(state.timedTriggers.length);
  for (const t of state.timedTriggers) {
    h.str(t.kind);
    h.num(t.sourceCardId);
    h.str(t.master);
    if (t.kind === "delayed") h.str(t.abilityId);
  }
  h.num(state.continuousEffects.length);
  for (const e of state.continuousEffects) {
    h.str(String(e.effectId));
    h.str(JSON.stringify(e.duration));
    h.str(String(e.counter?.count ?? null));
    if (e.link) {
      h.num(e.link.cards.length);
      for (const c of e.link.cards) {
        h.str(c.player);
        h.str(String(c.zone));
      }
    } else h.str("-");
  }
  const choice = state.pendingChoice;
  if (choice) {
    h.str(choice.player);
    h.str(choice.kind);
    h.num(choice.options.length);
    for (const o of choice.options) h.str(String(o.cardId));
  } else h.str("-");
  h.str(JSON.stringify(state.result));
  return h.done();
}

/** cyrb53 fed token by token (`stateHash`): each token is followed by a separator. */
class Hasher {
  private h1 = 0xdeadbeef;
  private h2 = 0x41c6ce57;

  str(text: string): void {
    let h1 = this.h1;
    let h2 = this.h2;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    this.h1 = Math.imul(h1 ^ 0x1f, 2654435761);
    this.h2 = Math.imul(h2 ^ 0x1f, 1597334677);
  }

  /** A number: whole ones as one 32-bit word each (low, high), others as text; then a marker. */
  num(n: number): void {
    if (Number.isSafeInteger(n)) {
      const lo = n | 0;
      const hi = Math.floor(n / 4294967296) | 0;
      let h1 = Math.imul(this.h1 ^ lo, 2654435761);
      let h2 = Math.imul(this.h2 ^ lo, 1597334677);
      h1 = Math.imul(h1 ^ hi, 2654435761);
      h2 = Math.imul(h2 ^ hi, 1597334677);
      this.h1 = Math.imul(h1 ^ 0x1e, 2654435761);
      this.h2 = Math.imul(h2 ^ 0x1e, 1597334677);
    } else this.str(String(n));
  }

  /** A card as `canonicalState` writes it: its id, with its statuses when it has any. */
  card(c: CardInstance): void {
    if (c.statuses?.length)
      this.str(`${c.cardId}:${JSON.stringify(c.statuses)}`);
    else this.num(c.cardId);
  }

  cards(list: readonly CardInstance[]): void {
    this.num(list.length);
    for (const c of list) this.card(c);
  }

  /** An unordered list (a hand, a discard pile, the monster deck): sorted first. */
  sortedCards(list: readonly CardInstance[]): void {
    this.num(list.length);
    if (list.every((c) => !c.statuses?.length)) {
      const ids = list.map((c) => c.cardId).sort((a, b) => a - b);
      for (const id of ids) this.num(id);
      return;
    }
    const keys = list
      .map((c) =>
        c.statuses?.length
          ? `${c.cardId}:${JSON.stringify(c.statuses)}`
          : String(c.cardId),
      )
      .sort();
    for (const k of keys) this.str(k);
  }

  done(): string {
    let { h1, h2 } = this;
    h1 =
      Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
      Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 =
      Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
      Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }
}

/** Forgets the states seen so far: a player made a choice, or a new turn began (13.1.1). */
export function resetLoopGuard(state: GameState): void {
  state.loopGuard = [];
}

/**
 * Records the current state after an automatic step. If the same state already occurred in this
 * turn with no player choice in between, nobody can stop the loop: the game is a draw (13.1.1.3).
 * Returns whether a loop was detected.
 */
export function guardLoop(state: GameState): boolean {
  if (state.result !== null) return false;
  const hash = stateHash(state);
  const repeated = state.loopGuard.includes(hash);
  if (!repeated && state.loopGuard.length < LOOP_STEP_LIMIT) {
    state.loopGuard.push(hash);
    return false;
  }
  const entry = appendLog(state, "infiniteLoop", null, {
    rule: "13.1.1.3",
    kind: repeated ? "repeatedState" : "stepLimit",
    hash,
  });
  state.loop = {
    kind: repeated ? "repeatedState" : "stepLimit",
    turn: state.turn,
    step: state.step,
    hash,
    seq: entry.seq,
  };
  state.result = { winner: null, reason: "draw", rule: "13.1.1.3" };
  state.pendingChoice = null;
  state.checkTiming = null;
  state.resolution = null;
  state.revealed = [];
  state.timedTriggers = [];
  state.manualQueue = [];
  state.standby = [];
  appendLog(state, "gameOver", null, {
    rule: "13.1.1.3",
    winner: null,
    reason: "draw",
  });
  return true;
}
