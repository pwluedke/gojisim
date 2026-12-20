// Teacher labels, the 3-seed vote (Dec 20): one 20,000-search deep search per decision reproduced
// its top move only about 60% of the time on a new seed. Given label files from several seeds of
// the same decisions, keep a decision only when 2 or more seeds pick the same move, and label it
// with that move; visits and values are averaged over the seeds that agree.
//
//   pnpm teacher-vote <out.jsonl> <labels.jsonl> <labels.jsonl> [<labels.jsonl> ...]
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Label } from "./label";

export interface Voted extends Label {
  seeds: number;
  agree: number;
}

/** The majority label of one decision, or `null` when no move has 2 or more seeds. */
export function vote(labels: readonly Label[]): Voted | null {
  const counts = new Map<string, number>();
  for (const l of labels)
    counts.set(l.deepPick, (counts.get(l.deepPick) ?? 0) + 1);
  let best = "";
  let top = 0;
  for (const [k, n] of counts)
    if (n > top) {
      top = n;
      best = k;
    }
  if (top < 2) return null;
  const agreeing = labels.filter((l) => l.deepPick === best);
  const first = agreeing[0]!;
  const moves = first.moves.map((m) => {
    const rows = agreeing.map((l) => l.moves.find((x) => x.key === m.key));
    const visits =
      rows.reduce((a, r) => a + (r?.visits ?? 0), 0) / agreeing.length;
    const means = rows
      .map((r) => r?.mean)
      .filter((x): x is number => typeof x === "number");
    return {
      ...m,
      visits,
      mean: means.length
        ? means.reduce((a, b) => a + b, 0) / means.length
        : null,
    };
  });
  return { ...first, deepPick: best, moves, seeds: labels.length, agree: top };
}

function main(): void {
  const root = process.env["INIT_CWD"] ?? process.cwd();
  const [outArg, ...inputs] = process.argv.slice(2);
  if (!outArg || inputs.length < 2)
    throw new Error(
      "Usage: teacher-vote <out.jsonl> <labels.jsonl> <labels.jsonl> [...]",
    );
  const byDecision = new Map<string, Label[]>();
  for (const file of inputs)
    for (const line of readFileSync(resolve(root, file), "utf8")
      .split("\n")
      .filter(Boolean)) {
      const l = JSON.parse(line) as Label;
      const k = `${l.file}|${l.at}`;
      byDecision.set(k, [...(byDecision.get(k) ?? []), l]);
    }
  const kept: Voted[] = [];
  for (const labels of byDecision.values()) {
    const v = vote(labels);
    if (v) kept.push(v);
  }
  writeFileSync(
    resolve(root, outArg),
    kept.map((v) => JSON.stringify(v)).join("\n") + "\n",
  );
  const all3 = kept.filter((v) => v.agree === v.seeds).length;
  console.log(
    `${byDecision.size} decisions; kept ${kept.length} (2+ seeds agree), ${all3} with every seed agreeing`,
  );
}

if (process.argv[1] && /teacher[\\/]vote\.ts$/.test(process.argv[1])) main();
