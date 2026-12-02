// Bot check on Actions, report job: once every job's journals are decrypted into
// <repo>/bot-reports/runs/, checks that every game of every (arm, matchup) is there, then has the
// tested commit's `bots-plan` write the reports (it finds every game played and plays none).
// A missing game stops it here, before anything is added up or posted.
//
// node .github/bot-check/finish.mjs <repo> <set.json> <deckRoot> <offs> <seed> [games]
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { units } from "./matrix.mjs";
import { writePlans } from "./plans.mjs";

const [repo, setFile, deckRoot, offs, seed, games = "0"] =
  process.argv.slice(2);
const set = JSON.parse(readFileSync(setFile, "utf8"));
const root = resolve(repo);
const files = writePlans(root, set, deckRoot, offs, seed, games);
const all = units(set, offs, games);

// The games in each journal folder, by folder: `<seed>-<id>-<12 hex>` (journal.ts).
const runs = join(root, "bot-reports", "runs");
const folders = existsSync(runs) ? readdirSync(runs) : [];
const played = (dir) => {
  const got = new Set();
  for (const f of readdirSync(join(runs, dir)).filter((x) =>
    x.endsWith(".jsonl"),
  ))
    for (const line of readFileSync(join(runs, dir, f), "utf8").split("\n"))
      try {
        if (line.trim()) got.add(JSON.parse(line).game);
      } catch {
        // A cut-off line: that game counts as missing.
      }
  return got.size;
};
const reported = (u) =>
  existsSync(join(root, "bot-reports", "plans", u.arm, `${u.matchup.id}.json`));
// Each matchup's folders, one per arm: every one full, and as many as the unreported arms.
let short = 0;
const ids = [...new Set(all.map((u) => u.matchup.id))];
for (const id of ids) {
  const mine = all.filter((u) => u.matchup.id === id && !reported(u));
  if (mine.length === 0) continue;
  const prefix = `${seed}-${id}`.replace(/[^\w.-]/g, "_");
  const dirs = folders.filter((f) =>
    new RegExp(`^${prefix.replace(/[.]/g, "\\.")}-[0-9a-f]{12}$`).test(f),
  );
  const full = dirs.filter((d) => played(d) >= mine[0].matchup.games).length;
  if (full < mine.length) short += mine.length - full;
}
if (short > 0) {
  console.error(
    `Incomplete: ${short} of ${all.length} units are missing games. Nothing is added up or posted; rerun with resume_run set to this run.`,
  );
  process.exit(1);
}
const tsx = join(root, "tools", "bots", "node_modules", ".bin", "tsx");
for (const file of Object.values(files)) {
  const r = spawnSync(
    tsx,
    [join(root, "tools", "bots", "src", "plan.ts"), file],
    {
      cwd: join(root, "tools", "bots"),
      env: { ...process.env, INIT_CWD: root, GOJISIM_FREEZE: "1" },
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (r.status !== 0) {
    console.error(`writing the reports failed (exit ${r.status})`);
    process.exit(1);
  }
}
const missing = all.filter((u) => !reported(u)).length;
if (missing > 0) {
  console.error(`${missing} of ${all.length} reports missing`);
  process.exit(1);
}
console.log(`${all.length} units reported`);
