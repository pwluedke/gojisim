// Bot check on Actions: one matrix job plays its share of the units with the tested commit's own
// `pnpm bots-plan` (as the Mac does from a pinned worktree), so a check at an older commit plays
// that commit's bot. Reports land in <repo>/bot-reports/plans/<arm>/<matchup>.json.
//
// node .github/bot-check/job.mjs <repo> <set.json> <deckRoot> <offs> <jobs> <job> <seed> [games]
//
// The plan runs quietly: its output (matchup ids, deck names) goes to a file that is encrypted
// with the reports, never to the job log. The log gets counts only.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { split, units } from "./matrix.mjs";

const [repo, setFile, deckRoot, offs, jobs, job, seed, games = "0"] =
  process.argv.slice(2);
const set = JSON.parse(readFileSync(setFile, "utf8"));
const mine = split(units(set, offs, games), jobs)[Number(job)] ?? [];
const root = resolve(repo);
const decks = resolve(deckRoot);
const deck = (d) => {
  const [file, name] = d.split("#");
  return `${join(decks, file)}#${name}`;
};
const work = join(root, "bot-reports", "check-plans");
mkdirSync(work, { recursive: true });
const byArm = new Map();
for (const u of mine) byArm.set(u.arm, [...(byArm.get(u.arm) ?? []), u]);
let failed = 0;
for (const [arm, list] of byArm) {
  const plan = {
    name: arm,
    // The same defaults as the Mac's check plans: Hard against Hard, no clock (tries, not
    // seconds), the seed `<seed>-<matchup id>` per matchup.
    defaults: { a: "hard", b: "hard", seed, workers: 4, deterministic: true },
    matchups: list.map((u) => ({
      id: u.matchup.id,
      aDeck: deck(u.matchup.aDeck),
      bDeck: deck(u.matchup.bDeck),
      games: u.matchup.games,
      ...(u.settings ? { aSettings: u.settings } : {}),
    })),
  };
  const file = join(work, `${arm}-job${job}.json`);
  writeFileSync(file, JSON.stringify(plan, null, 2));
  const r = spawnSync(
    join(root, "tools", "bots", "node_modules", ".bin", "tsx"),
    [join(root, "tools", "bots", "src", "plan.ts"), file],
    {
      cwd: join(root, "tools", "bots"),
      env: { ...process.env, INIT_CWD: root, GOJISIM_FREEZE: "1" },
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  writeFileSync(
    join(root, "bot-reports", `job${job}-${arm}.log`),
    `${r.stdout ?? ""}${r.stderr ?? ""}`,
  );
  if (r.status !== 0) failed++;
  console.log(
    `job ${job}: arm ${arm}: ${list.length} matchups, exit ${r.status}`,
  );
}
if (failed > 0) process.exit(1);
