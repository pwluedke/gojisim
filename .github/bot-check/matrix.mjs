// Bot check on Actions (Paul, Dec 1): the arms and the job split of one paired check.
//
// node .github/bot-check/matrix.mjs <set.json> <offs> <jobs> [games]
//
// <set.json> is a deck set from gojisim-private (`bot-check/sets/<name>.json`):
//   { "matchups": [{ "id": "wr15-vs-monsterx", "aDeck": "decks/x.txt#Name", "bDeck": "...",
//                    "games": 12, "mirror": false }], "labels": { "wr15": "Wrangler" } }
// <offs> is each switch-off arm's settings, `;`-separated (`wranglerPushPurpose=0;x=0,y=0`).
// The arms are `on` (no settings) and `off-1`, `off-2`, ...; the games are split, not the
// matchups (Monarch, Dec 1: one slow matchup on one job set the wall time). Every (arm, matchup,
// game) is dealt in turn to one of <jobs> x WORKERS lanes, so each matchup's games spread over
// all of them. A lane plays game g of a matchup alone (the bot runner's `--shard g/<games>`), with
// the same seed per game as a whole run. Nothing private is printed: only counts and indexes.
import { readFileSync } from "node:fs";
import { bSettings } from "./bsettings.mjs";

export function arms(offs) {
  const off = offs
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  return [
    { name: "on", settings: "" },
    ...off.map((settings, i) => ({ name: `off-${i + 1}`, settings })),
  ];
}

export function units(set, offs, games) {
  const out = [];
  for (const arm of arms(offs))
    for (const m of set.matchups)
      out.push({
        arm: arm.name,
        settings: arm.settings,
        matchup: {
          ...m,
          games: Number(games) > 0 ? Number(games) : (m.games ?? 12),
        },
      });
  return out;
}

/** Lanes per job: a hosted runner has 4 cores. */
export const WORKERS = 4;

/** The job count, at least 1. */
export const jobCount = (jobs) => Math.max(1, Number(jobs) || 1);

/**
 * Every job's lanes, each a list of { unit, game } (unit indexes into `units(...)`): the games
 * dealt round robin over jobs x WORKERS lanes, a unit's games in turn.
 */
export function deal(all, jobs) {
  const n = jobCount(jobs);
  const lanes = Array.from({ length: n * WORKERS }, () => []);
  let i = 0;
  all.forEach((u, unit) => {
    for (let game = 0; game < u.matchup.games; game++)
      lanes[i++ % lanes.length].push({ unit, game });
  });
  return Array.from({ length: n }, (_, job) =>
    lanes.slice(job * WORKERS, (job + 1) * WORKERS),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [setFile, offs = "", jobs = "16", games = "0"] = process.argv.slice(2);
  bSettings(); // throws on a b_settings that isn't name=number pairs
  const set = JSON.parse(readFileSync(setFile, "utf8"));
  const all = units(set, offs, games);
  const lanes = deal(all, jobs).flat();
  // Counts only: games per lane, most and least.
  const sizes = lanes.map((l) => l.length);
  console.error(
    `${all.length} units, ${sizes.reduce((x, y) => x + y, 0)} games on ${lanes.length} lanes (${Math.min(...sizes)} to ${Math.max(...sizes)} each)`,
  );
  // The matrix GitHub reads: job indexes only.
  process.stdout.write(
    JSON.stringify({
      include: Array.from({ length: jobCount(jobs) }, (_, job) => ({ job })),
    }),
  );
}
