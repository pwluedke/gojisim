// Bot check on Actions: one matrix job plays its lanes' games (matrix.mjs `deal`) with the tested
// commit's own bot runner, each game alone (`--shard g/<games>`), so a check at an older commit
// plays that commit's bot. The games journal in <repo>/bot-reports/runs/; the report job turns
// the journals into reports (finish.mjs).
//
// node .github/bot-check/job.mjs <repo> <set.json> <deckRoot> <offs> <jobs> <job> <seed> [games]
//
// The runner's output (matchup ids, deck names) goes to a file that is encrypted with the
// journals, never to the job log. The log gets counts and times only.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deal, units } from "./matrix.mjs";
import { writePlans } from "./plans.mjs";

const [repo, setFile, deckRoot, offs, jobs, job, seed, games = "0"] =
  process.argv.slice(2);
const set = JSON.parse(readFileSync(setFile, "utf8"));
const root = resolve(repo);
const all = units(set, offs, games);
const lanes = deal(all, jobs)[Number(job)] ?? [];
const files = writePlans(root, set, deckRoot, offs, seed, games);
const tsx = join(root, "tools", "bots", "node_modules", ".bin", "tsx");
const here = dirname(fileURLToPath(import.meta.url));
// Each matchup's arguments from the tested commit's plan runner.
const got = spawnSync(
  tsx,
  [join(here, "args.mts"), root, ...Object.values(files)],
  { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
);
if (got.status !== 0) {
  console.error(`job ${job}: the plan runner's arguments failed`);
  process.exit(1);
}
const args = JSON.parse(got.stdout);
const log = join(root, "bot-reports", `job${job}.log`);
// GOJISIM_STRICT_SETTINGS (Dec 7): an arm's setting the bots don't know (a private switch whose
// rule didn't load, or a typo) fails the job at once instead of playing identical arms.
const env = {
  ...process.env,
  INIT_CWD: root,
  GOJISIM_FREEZE: "1",
  GOJISIM_STRICT_SETTINGS: "1",
};

const play = (unit, game) =>
  new Promise((done) => {
    const u = all[unit];
    const a = args[files[u.arm]][u.matchup.id];
    // A matchup already reported (a resumed check) needs none of its games.
    const report = a[a.indexOf("--report") + 1];
    if (report && existsSync(resolve(root, report))) return done(0);
    const child = spawn(
      tsx,
      [
        join(root, "tools", "bots", "src", "main.ts"),
        ...a,
        "--shard",
        `${game}/${u.matchup.games}`,
      ],
      { cwd: join(root, "tools", "bots"), env },
    );
    const keep = (d) => appendFileSync(log, d);
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("exit", (code) => done(code));
  });

const started = Date.now();
const mins = () => Math.round((Date.now() - started) / 6000) / 10;
let failed = 0;
await Promise.all(
  lanes.map(async (lane, w) => {
    for (const { unit, game } of lane) {
      const code = await play(unit, game);
      if (code !== 0) failed++;
    }
    console.log(
      `job ${job} lane ${w}: ${lane.length} games done at ${mins()} min`,
    );
  }),
);
console.log(
  `job ${job}: ${lanes.flat().length} games in ${mins()} min, ${failed} failed`,
);
if (failed > 0) process.exit(1);
