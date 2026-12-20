// Card stats report (Paul, Dec 19): per card and deck, how the deck's win rate moves when the card
// is in the opening hand, drawn by turn 3, or played by turn 4 ("lift" against the deck's overall
// win rate), and how often a drawn copy is never used. Lifts are correlations, not causes: a
// card drawn in long games or played by a winning side looks better than it is. A lift only
// becomes a finding when a deep search of sample spots backs it (Monarch, Dec 19).
//
//   pnpm card-stats <plan.json> <records dir> [out.json]
//
// Records and deck lists are private: the output stays local (bot-reports/ is git-ignored).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { GameRecord } from "@gojisim/engine";
import { type CopyEvents, cardStatsOf } from "./cardStats";
import { loadDeck } from "./decks";

/** Below this many games a subset's win rate is marked "too few" (Monarch, Dec 19). */
export const TOO_FEW = 100;
/** "Played by turn N": a copy played (battle, monster or strategy) on the owner's turns 1..N. */
export const PLAYED_BY = 4;
/** "Drawn by turn N": in hand by the end of the owner's turn N (0 = the opening hand). */
export const DRAWN_BY = 3;

export interface Rate {
  games: number;
  wins: number;
  /** Win rate minus the deck's overall win rate, in percentage points. */
  lift: number;
  /** Wilson 95% range of the subset's win rate, in percent. */
  low: number;
  high: number;
  tooFew: boolean;
}

export interface CardRow {
  deck: string;
  card: string;
  /** Games the deck played with this card in it. */
  gamesWithCard: number;
  opening: Rate;
  drawnBy: Rate;
  playedBy: Rate;
  /** Drawn copies never used by game end, over all drawn copies. */
  deadRate: number;
  drawnCopies: number;
}

export interface DeckRow {
  deck: string;
  games: number;
  wins: number;
  cards: CardRow[];
}

/** One seat of one game: the deck it played, whether it won, and its copies' events. */
export interface SeatGame {
  deck: string;
  won: boolean;
  copies: CopyEvents[];
}

export function wilson(wins: number, n: number): [number, number] {
  if (n === 0) return [0, 100];
  const z = 1.96;
  const p = wins / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [100 * (c - h), 100 * (c + h)];
}

function rate(wins: number, games: number, base: number): Rate {
  const [low, high] = wilson(wins, games);
  return {
    games,
    wins,
    lift: games ? (100 * wins) / games - base : 0,
    low,
    high,
    tooFew: games < TOO_FEW,
  };
}

const PLAYS = new Set(["playBattle", "playMonster", "activateStrategy"]);

/** Per deck and card, from many seat-games. */
export function aggregate(seats: SeatGame[]): DeckRow[] {
  const byDeck = new Map<string, SeatGame[]>();
  for (const s of seats) byDeck.set(s.deck, [...(byDeck.get(s.deck) ?? []), s]);
  const decks: DeckRow[] = [];
  for (const [deck, games] of byDeck) {
    const wins = games.filter((g) => g.won).length;
    const base = (100 * wins) / games.length;
    const cards = new Set(games.flatMap((g) => g.copies.map((c) => c.card)));
    const rows: CardRow[] = [];
    for (const card of cards) {
      let withCard = 0;
      const sub = { opening: [0, 0], drawnBy: [0, 0], playedBy: [0, 0] };
      let drawn = 0;
      let dead = 0;
      for (const g of games) {
        const mine = g.copies.filter((c) => c.card === card);
        if (mine.length === 0) continue;
        withCard++;
        const hit = (key: keyof typeof sub, yes: boolean) => {
          if (!yes) return;
          sub[key][0]! += 1;
          if (g.won) sub[key][1]! += 1;
        };
        hit(
          "opening",
          mine.some((c) => c.opening),
        );
        hit(
          "drawnBy",
          mine.some((c) => c.drawnTurn !== null && c.drawnTurn <= DRAWN_BY),
        );
        hit(
          "playedBy",
          mine.some(
            (c) =>
              c.exit !== null &&
              PLAYS.has(c.exit.kind) &&
              c.exit.turn <= PLAYED_BY,
          ),
        );
        for (const c of mine)
          if (c.drawnTurn !== null) {
            drawn++;
            if (c.exit === null) dead++;
          }
      }
      rows.push({
        deck,
        card,
        gamesWithCard: withCard,
        opening: rate(sub.opening[1]!, sub.opening[0]!, base),
        drawnBy: rate(sub.drawnBy[1]!, sub.drawnBy[0]!, base),
        playedBy: rate(sub.playedBy[1]!, sub.playedBy[0]!, base),
        deadRate: drawn ? dead / drawn : 0,
        drawnCopies: drawn,
      });
    }
    decks.push({ deck, games: games.length, wins, cards: rows });
  }
  return decks;
}

/** The deck card numbers of a main deck, sorted, as one string. */
function mainKey(cards: { deckCardNumber: string }[]): string {
  return cards
    .map((c) => c.deckCardNumber)
    .sort()
    .join(",");
}

function main(): void {
  // Paths are relative to where `pnpm card-stats` was run, not this package.
  const root = process.env["INIT_CWD"] ?? process.cwd();
  const [planArg, recordsArg, outArg] = process.argv.slice(2);
  if (!planArg || !recordsArg)
    throw new Error("Usage: card-stats <plan.json> <records dir> [out.json]");
  const planFile = resolve(root, planArg);
  const recordsDir = resolve(root, recordsArg);
  const outFile = outArg ? resolve(root, outArg) : undefined;
  const plan = JSON.parse(readFileSync(planFile, "utf8")) as {
    matchups: { id: string; aDeck: string; bDeck: string }[];
  };
  const base = dirname(planFile);
  const seats: SeatGame[] = [];
  let mirrors = 0;
  for (const m of plan.matchups) {
    const dir = join(recordsDir, m.id);
    let files: string[];
    try {
      files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    } catch {
      continue;
    }
    const a = loadDeck(m.aDeck, base, "card-stats");
    const b = loadDeck(m.bDeck, base, "card-stats");
    const keyA = mainKey(a.mainDeck);
    const keyB = mainKey(b.mainDeck);
    // A mirror's two seats are the same deck, winning exactly half between them: it says nothing
    // about a card's lift, so mirrors are left out (they're reported apart elsewhere).
    if (keyA === keyB) {
      mirrors += files.length;
      continue;
    }
    for (const f of files) {
      const record = JSON.parse(
        readFileSync(join(dir, f), "utf8"),
      ) as GameRecord;
      const stats = cardStatsOf(record);
      for (const setup of record.decks) {
        const key = mainKey(setup.mainDeck);
        const deck = key === keyA ? a.name : key === keyB ? b.name : null;
        if (!deck)
          throw new Error(
            `${m.id}/${f}: seat ${setup.id} matches neither deck`,
          );
        seats.push({
          deck,
          won: stats.winner === setup.id,
          copies: stats.copies.filter((c) => c.owner === setup.id),
        });
      }
    }
  }
  const decks = aggregate(seats);
  const out = outFile ?? join(recordsDir, "..", "card-stats.json");
  writeFileSync(out, JSON.stringify(decks, null, 1));
  console.log(
    `${seats.length} seat-games, ${decks.length} decks (${mirrors} mirror games left out) → ${out}`,
  );
}

if (process.argv[1] && /cardStatsReport\.ts$/.test(process.argv[1])) main();
