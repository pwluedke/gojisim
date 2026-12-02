// Bot check: each matchup's `pnpm bots` arguments, from the tested commit's own plan runner (so
// a lane's games journal exactly where that commit's `bots-plan` looks for them).
//
// tsx .github/bot-check/args.mts <repo> <plan.json>...   prints {"<plan file>": {"<id>": [args]}}
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [repo, ...files] = process.argv.slice(2);
const { matchupArgs } = (await import(
  pathToFileURL(join(resolve(repo as string), "tools/bots/src/plan.ts")).href
)) as {
  matchupArgs: (plan: unknown, m: { id: string }) => string[];
};
const out: Record<string, Record<string, string[]>> = {};
for (const f of files) {
  const plan = JSON.parse(readFileSync(f, "utf8")) as {
    matchups: { id: string }[];
  };
  out[f] = Object.fromEntries(
    plan.matchups.map((m) => [m.id, matchupArgs(plan, m)]),
  );
}
process.stdout.write(JSON.stringify(out));
