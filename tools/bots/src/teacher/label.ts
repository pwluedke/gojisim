// Teacher labels, step 2 (bot-learning item 4A, Paul, Dec 19): a deep search (20,000 searches,
// no time limit) at each sampled decision, from the decider's own view (`runDecision`). Each line
// keeps the record and decision index, so a label can be reproduced, plus every legal move's
// visits and mean value and the time taken. Records and labels hold decks: they stay local.
//
//   pnpm teacher-label <records dir> <screened.jsonl> <out.jsonl> [shard/of]
import { appendFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { GameRecord } from "@gojisim/engine";
import { runDecision } from "../decision";
import type { Screened } from "./sample";

/** Searches per deep label (Paul's outline, Dec 19). */
export const DEEP_SEARCHES = 20_000;

export interface Label {
  file: string;
  at: number;
  player: string;
  /** Wall time of the deep search, in ms. */
  ms: number;
  deepPick: string;
  hardPick: string;
  x3Pick: string;
  moves: { key: string; label: string; visits: number; mean: number | null }[];
}

/**
 * A label's deep search. `seedTag` gives another seed (the 3-seed relabel, Dec 20: one seed's
 * top move reproduced only about 60% of the time); empty is the first labels' seed.
 */
export function label(dir: string, s: Screened, seedTag = ""): Label {
  const record = JSON.parse(
    readFileSync(join(dir, s.file), "utf8"),
  ) as GameRecord;
  const start = performance.now();
  const run = runDecision(record, s.at, {
    difficulty: 90,
    seed: `teacher-deep-${s.file}-${s.at}${seedTag ? `-${seedTag}` : ""}`,
    settings: { iterations: DEEP_SEARCHES, maxMs: Number.POSITIVE_INFINITY },
  });
  const ms = Math.round(performance.now() - start);
  return {
    file: s.file,
    at: s.at,
    player: run.player,
    ms,
    deepPick: run.rows.find((r) => r.chosen)?.key ?? "",
    hardPick: s.hardPick,
    x3Pick: s.x3Pick,
    // Moves that share a key (copies of one card) share one search node: one row each.
    moves: run.rows
      .filter((r, i) => run.rows.findIndex((o) => o.key === r.key) === i)
      .map((r) => ({
        key: r.key,
        label: r.label,
        visits: r.visits,
        mean: r.mean,
      })),
  };
}

function main(): void {
  const root = process.env["INIT_CWD"] ?? process.cwd();
  // `--seed <tag>`: another seed for the same decisions (the 3-seed relabel).
  const args = process.argv.slice(2);
  const at = args.indexOf("--seed");
  const seedTag = at >= 0 ? (args[at + 1] ?? "") : "";
  if (at >= 0) args.splice(at, 2);
  const [dirArg, inArg, outArg, shardArg] = args;
  if (!dirArg || !inArg || !outArg)
    throw new Error(
      "Usage: teacher-label <records dir> <screened.jsonl> <out.jsonl> [shard/of] [--seed <tag>]",
    );
  const dir = resolve(root, dirArg);
  const out = resolve(root, outArg);
  const [shard, of] = (shardArg ?? "0/1").split("/").map(Number) as [
    number,
    number,
  ];
  const items = readFileSync(resolve(root, inArg), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Screened)
    .filter((_, i) => i % of === shard);
  for (const s of items) {
    try {
      appendFileSync(out, `${JSON.stringify(label(dir, s, seedTag))}\n`);
    } catch (e) {
      console.error(`${s.file} --at ${s.at}: ${String(e).slice(0, 120)}`);
    }
  }
}

if (process.argv[1] && /teacher[\\/]label\.ts$/.test(process.argv[1])) main();
