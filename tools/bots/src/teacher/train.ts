// Bot-learning item 4B (Paul, Dec 19): fit the learned move prior on the teacher labels. Each
// label is one decision (record + index) with the deep search's visits per move; the target is
// each move's share of the search's visits (starting visits taken off). A linear softmax over a
// decision's moves, on hashed features (`learned/features.ts`), is fit by stochastic gradient
// steps. 20% of the games are held out, so the check is on games the model never saw.
//
//   pnpm teacher-train <records dir> <labels.jsonl> <weights.json> [epochs] [rate]
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type GameRecord, type PlayerId, replay } from "@gojisim/engine";
import {
  BUCKETS,
  contextOf,
  featuresOf,
} from "../../../../packages/bot/src/learned/features";
import { normalizeSeed } from "@gojisim/engine";

interface Label {
  file: string;
  at: number;
  player: string;
  deepPick: string;
  hardPick: string;
  x3Pick: string;
  moves: { key: string; visits: number }[];
}

export interface Example {
  file: string;
  feats: number[][];
  target: number[];
  deep: number;
  hard: number;
}

/** Starting visits each move gets before the search (`priorVisits`), taken off the targets. */
const PRIOR = 20;

export function softmax(scores: number[]): number[] {
  const m = Math.max(...scores);
  const e = scores.map((s) => Math.exp(s - m));
  const z = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / z);
}

export function score(w: Float64Array, feats: number[]): number {
  let s = 0;
  for (const f of feats) s += w[f]!;
  return s;
}

/** One pass of stochastic gradient steps (cross-entropy against the visit shares, L2). */
export function epoch(
  w: Float64Array,
  data: Example[],
  rate: number,
  l2: number,
): void {
  for (const ex of data) {
    const p = softmax(ex.feats.map((f) => score(w, f)));
    ex.feats.forEach((f, i) => {
      const g = p[i]! - ex.target[i]!;
      for (const b of f) w[b] = w[b]! - rate * (g + l2 * w[b]!);
    });
  }
}

/** Held-out agreement: the model's top move vs the deep search's, and Hard's for comparison. */
export function agreement(
  w: Float64Array,
  data: Example[],
): {
  model: number;
  hard: number;
  mass: number;
  random: number;
  whereHardMisses: number;
  misses: number;
} {
  let model = 0;
  let hard = 0;
  let mass = 0;
  let random = 0;
  let fixes = 0;
  let misses = 0;
  for (const ex of data) {
    const s = ex.feats.map((f) => score(w, f));
    const best = s.indexOf(Math.max(...s));
    if (best === ex.deep) model++;
    if (ex.hard === ex.deep) hard++;
    else {
      misses++;
      if (best === ex.deep) fixes++;
    }
    mass += softmax(s)[ex.deep]!;
    random += 1 / ex.feats.length;
  }
  const n = Math.max(data.length, 1);
  return {
    model: model / n,
    hard: hard / n,
    mass: mass / n,
    random: random / n,
    whereHardMisses: fixes / Math.max(misses, 1),
    misses,
  };
}

function main(): void {
  const root = process.env["INIT_CWD"] ?? process.cwd();
  const [dirArg, labelsArg, outArg, epochsArg, rateArg] = process.argv
    .slice(2)
    .filter((a) => a !== "--cards");
  if (!dirArg || !labelsArg || !outArg)
    throw new Error(
      "Usage: teacher-train <records dir> <labels.jsonl> <weights.json> [epochs] [rate]",
    );
  const dir = resolve(root, dirArg);
  // `--cards`: card-number features too (stays on the Mac: the weights would show the decks).
  const withCards = process.argv.includes("--cards");
  const labels = readFileSync(resolve(root, labelsArg), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Label);
  const examples: Example[] = [];
  for (const l of labels) {
    const moves = l.moves.filter((m) => m.key);
    const shares = moves.map((m) => Math.max(0, m.visits - PRIOR));
    const total = shares.reduce((a, b) => a + b, 0);
    const deep = moves.findIndex((m) => m.key === l.deepPick);
    if (total <= 0 || deep < 0 || moves.length < 2) continue;
    const record = JSON.parse(
      readFileSync(join(dir, l.file), "utf8"),
    ) as GameRecord;
    const state = replay(record, l.at);
    const context = contextOf(state, l.player as PlayerId);
    examples.push({
      file: l.file,
      feats: moves.map((m) =>
        featuresOf(state, l.player as PlayerId, m.key, context, withCards),
      ),
      target: shares.map((x) => x / total),
      deep,
      hard: moves.findIndex((m) => m.key === l.hardPick),
    });
  }
  // Hold out a fifth of the games, by a hash of the file name.
  const held = (file: string) => normalizeSeed(`hold-${file}`) % 5 === 0;
  const train = examples.filter((e) => !held(e.file));
  const test = examples.filter((e) => held(e.file));
  const w = new Float64Array(BUCKETS);
  const epochs = Number(epochsArg ?? 20);
  const rate = Number(rateArg ?? 0.05);
  for (let e = 0; e < epochs; e++) {
    epoch(w, train, rate / (1 + e * 0.1), 1e-4);
    if (e % 5 === 4 || e === epochs - 1) {
      const a = agreement(w, test);
      console.log(
        `epoch ${e + 1}: held-out top-1 with deep ${(100 * a.model).toFixed(1)}% (Hard ${(100 * a.hard).toFixed(1)}%, a random pick ${(100 * a.random).toFixed(1)}%), mass on deep's move ${(100 * a.mass).toFixed(1)}%; where Hard misses the deep move (${a.misses}), the model finds it ${(100 * a.whereHardMisses).toFixed(1)}%`,
      );
    }
  }
  console.log(
    `${examples.length} decisions: ${train.length} train, ${test.length} held out`,
  );
  writeFileSync(
    resolve(root, outArg),
    JSON.stringify({
      buckets: BUCKETS,
      weights: [...w].map((x) => Math.round(x * 1e4) / 1e4),
    }),
  );
}

if (process.argv[1] && /teacher[\\/]train\.ts$/.test(process.argv[1])) main();
