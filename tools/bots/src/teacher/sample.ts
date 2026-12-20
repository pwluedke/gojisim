// Teacher labels, step 1 (bot-learning item 4A, Paul, Dec 19): pick decisions from recorded games
// to label with a deep search. Every decision with 2+ legal moves is a candidate; a seeded random
// set of them is pre-screened by searching each at Hard (811) and at 3x Hard (2,433), and the
// sample takes up to half from the ones where the two disagree, since that's where the fast bot
// most needs a teacher. Records hold decks, so the output stays local (bot-reports/ is ignored).
//
//   pnpm teacher-sample <records dir> <out.jsonl> <count> [candidates] [shard/of]
import { appendFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  advanceToDecision,
  applyAction,
  type GameRecord,
  getLegalActions,
  normalizeSeed,
  startGame,
} from "@gojisim/engine";
import { runDecision } from "../decision";

export interface Candidate {
  /** The record's path, relative to the records dir. */
  file: string;
  at: number;
}

export interface Screened extends Candidate {
  hardPick: string;
  x3Pick: string;
  disagree: boolean;
}

/** Every record file under `dir`, sorted. */
export function recordFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".json")) out.push(p);
    }
  };
  walk(dir);
  return out;
}

/** The decisions of one game with 2+ legal moves (conceding not counted). */
export function decisionsOf(record: GameRecord): number[] {
  let state = advanceToDecision(startGame(record));
  const at: number[] = [];
  record.actions.forEach((action, i) => {
    const who = state.pendingChoice?.player ?? state.turnPlayer;
    if (
      getLegalActions(state, who).filter((a) => a.type !== "concede").length >=
      2
    )
      at.push(i);
    state = advanceToDecision(applyAction(state, action));
  });
  return at;
}

/** A seeded pick of `n` items without repeats. */
export function pick<T>(items: T[], n: number, seed: string): T[] {
  // mulberry32, the engine's generator, seeded the engine's way.
  let s = normalizeSeed(seed);
  const random = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.slice(0, n);
}

/** Hard's and 3x Hard's moves at one decision, each on the same seed. */
export function screen(dir: string, c: Candidate): Screened {
  const record = JSON.parse(
    readFileSync(join(dir, c.file), "utf8"),
  ) as GameRecord;
  const seed = `teacher-${c.file}-${c.at}`;
  const hard = runDecision(record, c.at, { difficulty: 90, seed });
  const x3 = runDecision(record, c.at, {
    difficulty: 90,
    seed,
    settings: { iterations: 2433 },
  });
  const key = (run: typeof hard) => run.rows.find((r) => r.chosen)?.key ?? "";
  return {
    ...c,
    hardPick: key(hard),
    x3Pick: key(x3),
    disagree: key(hard) !== key(x3),
  };
}

function main(): void {
  const root = process.env["INIT_CWD"] ?? process.cwd();
  const [dirArg, outArg, countArg, candArg, shardArg] = process.argv.slice(2);
  if (!dirArg || !outArg || !countArg)
    throw new Error(
      "Usage: teacher-sample <records dir> <out.jsonl> <count> [candidates] [shard/of]",
    );
  const dir = resolve(root, dirArg);
  const out = resolve(root, outArg);
  const count = Number(countArg);
  const candidates = Number(candArg ?? count * 3);
  const [shard, of] = (shardArg ?? "0/1").split("/").map(Number) as [
    number,
    number,
  ];
  const all: Candidate[] = [];
  for (const f of recordFiles(dir)) {
    const record = JSON.parse(readFileSync(f, "utf8")) as GameRecord;
    for (const at of decisionsOf(record))
      all.push({ file: relative(dir, f), at });
  }
  const chosen = pick(all, candidates, "teacher-sample").filter(
    (_, i) => i % of === shard,
  );
  console.error(
    `${all.length} decisions in ${dir}; screening ${chosen.length} (shard ${shard}/${of})`,
  );
  for (const c of chosen) {
    try {
      appendFileSync(out, `${JSON.stringify(screen(dir, c))}\n`);
    } catch (e) {
      console.error(`${c.file} --at ${c.at}: ${String(e).slice(0, 120)}`);
    }
  }
}

if (process.argv[1] && /teacher[\\/]sample\.ts$/.test(process.argv[1])) main();
