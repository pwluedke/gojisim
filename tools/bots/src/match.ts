import {
  type Bot,
  type BotSettings,
  botInput,
  decklistsOf,
  seededRng,
  searchIterationsTotal,
} from "@gojisim/bot";
import type { NamedDeck } from "@gojisim/cards/deck-lists";
import { buildTestDeck } from "@gojisim/cards/test-decks";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  type Action,
  advanceToDecision,
  applyAction,
  detectCombos,
  type GameRecord,
  type GameState,
  newComboTracker,
  getLegalActions,
  type PlayerSetup,
  replay,
  reseedHidden,
  startGame,
} from "@gojisim/engine";
import { officialDeck } from "@gojisim/stress";

export type DeckSource = "official" | "random" | "mixed" | "meta";

/**
 * `mixed` (M13a): the two starters and random test decks of the four boosters. Each pair of games
 * plays one pairing with the seats swapped; the pairings cycle through every ordered pair.
 */
const MIXED = ["ESD01", "ESD02", "EBP01", "EBP02", "EBP03", "EBP04"];
const MIXED_PAIRS = MIXED.flatMap((x) =>
  MIXED.filter((y) => y !== x).map((y) => [x, y] as [string, string]),
);

/** The sets P1 and P2 play in a game. */
export function setsFor(game: number, source: DeckSource): [string, string] {
  if (source === "mixed")
    return MIXED_PAIRS[Math.floor(game / 2) % MIXED_PAIRS.length] as [
      string,
      string,
    ];
  return Math.floor(game / 2) % 2 === 0
    ? ["ESD01", "ESD02"]
    : ["ESD02", "ESD01"];
}

/** A game still running at this turn ends unfinished (counted as a draw). */
export const MATCH_TURN_CAP = 500;

export interface SeatedBot {
  bot: Bot;
  settings?: BotSettings;
}

export interface GameResult {
  game: number;
  seed: string;
  /** Bot a's seat (seats alternate game by game). */
  aSeat: "P1" | "P2";
  /** The sets P1 and P2 played. */
  decks: [string, string];
  winner: "a" | "b" | null;
  reason: string;
  turns: number;
  decisions: { a: number; b: number };
  /** Milliseconds spent in `chooseAction`. */
  ms: { a: number; b: number };
  /** M13a: each decision's milliseconds, for the median and p95 (rounded to 0.1 ms). */
  times?: { a: number[]; b: number[] };
  /** Dec 17: each bot's searches (iterations) summed over its decisions, for timed checks. */
  searches?: { a: number; b: number };
  /** Combos each bot completed (M5g), by combo id. */
  combos: { a: Record<string, number>; b: Record<string, number> };
  /**
   * A position game's first move by bot a (JSON), to tell whether a rule fires there: the arms
   * of a check differ at the position when their first moves do (Paul, Dec 2).
   */
  first?: string;
}

/**
 * Decks for one game: the sets alternate every 2 games, so with alternating seats each bot plays
 * each set from each seat.
 */
function decksFor(
  seed: string,
  game: number,
  source: DeckSource,
): [PlayerSetup, PlayerSetup] {
  const sets = setsFor(game, source);
  // Both games of a pair play the same decks, so swapping seats is the only difference.
  const pair = Math.floor(game / 2);
  return sets.map((set, i) => {
    const deck =
      source === "official" || (source === "mixed" && set.startsWith("ESD"))
        ? officialDeck(set)
        : buildTestDeck(
            set,
            source === "mixed"
              ? `${seed}-${pair}-${set}`
              : `${seed}-${game}-P${i + 1}`,
          );
    return {
      id: `P${i + 1}`,
      monsterDeck: deck.monsterDeck,
      mainDeck: deck.mainDeck,
    };
  }) as [PlayerSetup, PlayerSetup];
}

/** #170 options: a fixed deck per bot (deck-vs-deck), and a folder to keep each game's record. */
export interface MatchOptions {
  /** Bot a's and bot b's decks, whatever seat they sit in. */
  fixed?: { a: NamedDeck; b: NamedDeck };
  /** Each game's record goes here as `game-<n>.json` (`pnpm bot-explain` reads it). */
  recordDir?: string;
  /**
   * The `meta` source's decks (the top-tier list, the guard rule): each pair of games plays one
   * ordered pairing with the seats swapped, cycling through every ordered pair.
   */
  meta?: NamedDeck[];
  /**
   * Position checks (Paul, Dec 2): every game starts from this record cut before action `at`,
   * its main decks reshuffled with the game's seed (`reseedHidden`). Bot a sits in the seat that
   * decides there, the recorded bot's, in every game (a one-sided board isn't swapped); the
   * record's decks are both sides' lists.
   */
  position?: { record: GameRecord; at: number };
  /**
   * The bots' "today" (`YYYY-MM-DD`, Dec 4): the cards legal then make up the decks they guess for
   * the opponent (Q42). Pinned, a check plays the same whatever day each game runs; today if absent.
   */
  asOf?: string;
}

/** The `meta` source's two decks for a game (P1's, P2's): both games of a pair play the same. */
export function metaPairFor(game: number, count: number): [number, number] {
  const pairs: [number, number][] = [];
  for (let x = 0; x < count; x++)
    for (let y = 0; y < count; y++) if (x !== y) pairs.push([x, y]);
  return pairs[Math.floor(game / 2) % pairs.length] as [number, number];
}

/** The two seats' setups when each bot brings its own deck (#170). */
function fixedDecks(
  fixed: NonNullable<MatchOptions["fixed"]>,
  aSeat: "P1" | "P2",
): [PlayerSetup, PlayerSetup] {
  const [p1, p2] = aSeat === "P1" ? [fixed.a, fixed.b] : [fixed.b, fixed.a];
  return [p1, p2].map((deck, i) => ({
    id: `P${i + 1}`,
    monsterDeck: deck.monsterDeck,
    mainDeck: deck.mainDeck,
  })) as [PlayerSetup, PlayerSetup];
}

/** Plays one game between two bots, each deciding only from its own `BotInput`. */
export function playMatchGame(
  a: SeatedBot,
  b: SeatedBot,
  runSeed: string,
  game: number,
  source: DeckSource,
  turnCap = MATCH_TURN_CAP,
  options: MatchOptions = {},
): GameResult {
  const seed = `${runSeed}-${game}`;
  const at = options.position
    ? reseedHidden(
        replay(options.position.record, options.position.at),
        `${seed}-position`,
      )
    : null;
  const aSeat: "P1" | "P2" = at
    ? ((at.pendingChoice?.player ?? at.turnPlayer) as "P1" | "P2")
    : game % 2 === 0
      ? "P1"
      : "P2";
  const meta =
    !options.fixed && source === "meta"
      ? metaPairFor(game, options.meta?.length ?? 0).map(
          (i) => options.meta?.[i] as NamedDeck,
        )
      : null;
  if (source === "meta" && !options.fixed && (options.meta?.length ?? 0) < 2)
    throw new Error("--decks meta needs at least 2 decks");
  const decks = options.position
    ? options.position.record.decks
    : options.fixed
      ? fixedDecks(options.fixed, aSeat)
      : meta
        ? (meta.map((deck, i) => ({
            id: `P${i + 1}`,
            monsterDeck: deck.monsterDeck,
            mainDeck: deck.mainDeck,
          })) as [PlayerSetup, PlayerSetup])
        : decksFor(runSeed, game, source);
  const lists = decklistsOf(decks);
  const seats = {
    [aSeat]: { side: "a" as const, ...a, rng: seededRng(`${seed}-a`) },
    [aSeat === "P1" ? "P2" : "P1"]: {
      side: "b" as const,
      ...b,
      rng: seededRng(`${seed}-b`),
    },
  };
  const result: GameResult = {
    game,
    seed,
    aSeat,
    decks: options.position
      ? ["position P1", "position P2"]
      : options.fixed
        ? aSeat === "P1"
          ? [options.fixed.a.name, options.fixed.b.name]
          : [options.fixed.b.name, options.fixed.a.name]
        : meta
          ? [meta[0]?.name ?? "", meta[1]?.name ?? ""]
          : setsFor(game, source),
    winner: null,
    reason: "unfinished",
    turns: 0,
    decisions: { a: 0, b: 0 },
    ms: { a: 0, b: 0 },
    times: { a: [], b: [] },
    searches: { a: 0, b: 0 },
    combos: { a: {}, b: {} },
  };
  let state: GameState = at ?? advanceToDecision(startGame({ seed, decks }));
  const played: Action[] = [];
  const tracker = newComboTracker();
  let step = 0;
  while (state.result === null && state.turn <= turnCap) {
    const decider = state.pendingChoice?.player ?? state.turnPlayer;
    const seat = seats[decider];
    if (!seat) throw new Error(`No bot for ${decider}`);
    // Q42: only bots registered as knowing decklists (`hard-m12`, `hard-open`) or run with
    // `knowsDecklists=true` see their opponent's list; `botInput` drops it otherwise.
    const input = botInput(
      state,
      decider,
      lists,
      seat.rng,
      {
        ...(seat.bot.knowsDecklists ? { knowsDecklists: true } : {}),
        ...seat.settings,
      },
      options.asOf,
    );
    const start = performance.now();
    const searchesBefore = searchIterationsTotal();
    let action;
    try {
      action = seat.bot.chooseAction(input);
    } catch (err) {
      // A bot error: write the game so far, to replay the decision (`pnpm bot-explain`).
      const dump = process.env["GOJISIM_BOT_DUMP"];
      if (dump)
        writeFileSync(
          `${dump}/failed-${seed}.json`,
          JSON.stringify({
            version: 1,
            seed,
            decks,
            actions: played,
            decider,
            error: String(err),
          }),
        );
      throw err;
    }
    const took = performance.now() - start;
    result.ms[seat.side] += took;
    if (result.searches)
      result.searches[seat.side] += searchIterationsTotal() - searchesBefore;
    result.times?.[seat.side].push(Math.round(took * 10) / 10);
    result.decisions[seat.side]++;
    const legal = getLegalActions(state, decider).some(
      (l) => JSON.stringify(l) === JSON.stringify(action),
    );
    if (!legal)
      throw new Error(
        `${seat.bot.name} chose an illegal action ${JSON.stringify(action)} (game ${game}, step ${state.step})`,
      );
    const next = advanceToDecision(applyAction(state, action));
    for (const hit of detectCombos(tracker, state, action, next, step++)) {
      const side = seats[hit.player]?.side;
      if (!side) continue;
      const counts = result.combos[side];
      counts[hit.comboId] = (counts[hit.comboId] ?? 0) + 1;
    }
    if (at && seat.side === "a" && result.first === undefined)
      result.first = JSON.stringify(action);
    played.push(action);
    state = next;
  }
  result.turns = state.turn;
  // A position game's replay wouldn't reproduce its reshuffle, so it isn't written as a record.
  if (options.recordDir && !at) {
    // #170: the game as a record, to mine its lines and replay a decision (`pnpm bot-explain`).
    mkdirSync(options.recordDir, { recursive: true });
    const seatOf = (bot: SeatedBot) => ({
      kind: "bot",
      name: bot.bot.name,
      settings: bot.settings ?? {},
    });
    writeFileSync(
      `${options.recordDir}/game-${game}.json`,
      JSON.stringify({
        version: 1,
        seed,
        decks,
        actions: played,
        seats: {
          [aSeat]: seatOf(a),
          [aSeat === "P1" ? "P2" : "P1"]: seatOf(b),
        },
        botSeed: seed,
        aSeat,
        result: state.result,
      }),
    );
  }
  if (state.result) {
    result.reason = state.result.reason;
    result.winner =
      state.result.winner === null
        ? null
        : state.result.winner === aSeat
          ? "a"
          : "b";
  }
  return result;
}

/** Wilson score interval for a proportion, 95% (z = 1.96). */
export function wilson(
  successes: number,
  n: number,
  z = 1.96,
): [number, number] {
  if (n === 0) return [0, 1];
  const p = successes / n;
  const denominator = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denominator;
  const margin =
    (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denominator;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

export interface MatchSummary {
  a: string;
  b: string;
  games: number;
  seed: string;
  decks: DeckSource;
  /** #170 deck-vs-deck: the deck each bot brought. */
  aDeck?: string;
  bDeck?: string;
  /** Search bots ran without a time budget, so the run depends only on its seed. */
  deterministic?: boolean;
  wins: { a: number; b: number; draws: number };
  winRate: {
    a: { rate: number; ci95: [number, number] };
    b: { rate: number; ci95: [number, number] };
  };
  winReasons: Record<string, number>;
  averageTurns: number;
  msPerDecision: { a: number; b: number };
  /** M13a: median and 95th percentile milliseconds per decision. */
  msPercentiles?: {
    a: { median: number; p95: number; max: number };
    b: { median: number; p95: number; max: number };
  };
  /**
   * Combos each bot completed over the run (M5g), by combo id, plus the games with at least one
   * combo. M13 uses these for bot training and matchup analysis.
   */
  combos: {
    a: Record<string, number>;
    b: Record<string, number>;
    gamesWithCombo: { a: number; b: number };
  };
}

export function summarize(
  a: Bot,
  b: Bot,
  seed: string,
  decks: DeckSource,
  results: GameResult[],
): MatchSummary {
  const n = results.length;
  const wins = {
    a: results.filter((r) => r.winner === "a").length,
    b: results.filter((r) => r.winner === "b").length,
    draws: results.filter((r) => r.winner === null).length,
  };
  const reasons: Record<string, number> = {};
  for (const r of results) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  const round = (x: number, d = 3) => Number(x.toFixed(d));
  const rate = (w: number) => ({
    rate: round(n ? w / n : 0),
    ci95: wilson(w, n).map((x) => round(x)) as [number, number],
  });
  const per = (side: "a" | "b") => {
    const decisions = results.reduce((s, r) => s + r.decisions[side], 0);
    const ms = results.reduce((s, r) => s + r.ms[side], 0);
    return round(decisions ? ms / decisions : 0, 4);
  };
  return {
    a: a.name,
    b: b.name,
    games: n,
    seed,
    decks,
    wins,
    winRate: { a: rate(wins.a), b: rate(wins.b) },
    winReasons: reasons,
    averageTurns: round(
      n ? results.reduce((s, r) => s + r.turns, 0) / n : 0,
      2,
    ),
    msPerDecision: { a: per("a"), b: per("b") },
    msPercentiles: {
      a: percentiles(results, "a"),
      b: percentiles(results, "b"),
    },
    combos: {
      a: totalCombos(results, "a"),
      b: totalCombos(results, "b"),
      gamesWithCombo: {
        a: results.filter((r) => Object.keys(r.combos?.a ?? {}).length > 0)
          .length,
        b: results.filter((r) => Object.keys(r.combos?.b ?? {}).length > 0)
          .length,
      },
    },
  };
}

/** One side's median and p95 milliseconds per decision over every game. */
function percentiles(
  results: GameResult[],
  side: "a" | "b",
): { median: number; p95: number; max: number } {
  const all = results
    .flatMap((r) => r.times?.[side] ?? [])
    .sort((x, y) => x - y);
  const at = (q: number) =>
    all.length
      ? (all[Math.min(all.length - 1, Math.floor(q * all.length))] as number)
      : 0;
  return { median: at(0.5), p95: at(0.95), max: all.at(-1) ?? 0 };
}

/** One side's combo counts summed over games, by combo id (sorted). */
function totalCombos(
  results: GameResult[],
  side: "a" | "b",
): Record<string, number> {
  const total: Record<string, number> = {};
  for (const r of results)
    for (const [id, n] of Object.entries(r.combos?.[side] ?? {}))
      total[id] = (total[id] ?? 0) + n;
  return Object.fromEntries(
    Object.entries(total).sort(([x], [y]) => x.localeCompare(y)),
  );
}
