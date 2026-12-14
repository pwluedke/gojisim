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
// Dec 13: progress lines, so a hang leaves a log (matchup ids, folder names and counts only:
// never a deck name or list).
const stamp = () => new Date().toISOString().slice(11, 19);
console.log(
  `${stamp()} ${all.length} units, ${folders.length} journal folders`,
);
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
  const counts = dirs.map((d) => played(d));
  const full = counts.filter((n) => n >= mine[0].matchup.games).length;
  console.log(
    `${stamp()} ${id}: ${full} of ${mine.length} arms full (${counts.join(", ") || "no folders"} of ${mine[0].matchup.games} games)`,
  );
  if (full < mine.length) short += mine.length - full;
}
if (short > 0) {
  console.error(
    `Incomplete: ${short} of ${all.length} units are missing games. Nothing is added up or posted; rerun with resume_run set to this run.`,
  );
  process.exit(1);
}
const tsx = join(root, "tools", "bots", "node_modules", ".bin", "tsx");
for (const [arm, file] of Object.entries(files)) {
  const started = Date.now();
  console.log(`${stamp()} writing arm ${arm}'s reports`);
  const r = spawnSync(
    tsx,
    [join(root, "tools", "bots", "src", "plan.ts"), file],
    {
      cwd: join(root, "tools", "bots"),
      // Dec 13: report-only: a game missing from the journal it reads fails at once (main.ts)
      // instead of being played here on one runner.
      env: {
        ...process.env,
        INIT_CWD: root,
        GOJISIM_FREEZE: "1",
        GOJISIM_REPORT_ONLY: "1",
      },
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: 20 * 60 * 1000,
    },
  );
  const secs = Math.round((Date.now() - started) / 1000);
  if (r.status !== 0) {
    // Only the tool's report-only line (a folder name and counts), never its other output.
    const why = `${r.stderr ?? ""}`
      .split("\n")
      .filter((l) => l.startsWith("report-only:"));
    console.error(
      `${stamp()} writing arm ${arm}'s reports failed after ${secs} s (${r.error?.code === "ETIMEDOUT" ? "timed out" : `exit ${r.status}`})`,
    );
    for (const line of why) console.error(line);
    process.exit(1);
  }
  console.log(`${stamp()} arm ${arm}'s reports written in ${secs} s`);
}
const missing = all.filter((u) => !reported(u)).length;
if (missing > 0) {
  console.error(`${missing} of ${all.length} reports missing`);
  process.exit(1);
}
console.log(`${all.length} units reported`);
