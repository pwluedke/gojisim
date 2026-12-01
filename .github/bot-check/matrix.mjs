// Bot check on Actions (Paul, Dec 1): the arms and the job split of one paired check.
//
// node .github/bot-check/matrix.mjs <set.json> <offs> <jobs> [games]
//
// <set.json> is a deck set from gojisim-private (`bot-check/sets/<name>.json`):
//   { "matchups": [{ "id": "wr15-vs-monsterx", "aDeck": "decks/x.txt#Name", "bDeck": "...",
//                    "games": 12, "mirror": false }], "labels": { "wr15": "Wrangler" } }
// <offs> is each switch-off arm's settings, `;`-separated (`wranglerPushPurpose=0;x=0,y=0`).
// The arms are `on` (no settings) and `off-1`, `off-2`, ...; every (arm, matchup) unit goes to
// one of at most <jobs> jobs, round robin. Nothing private is printed: only counts and indexes.
import { readFileSync } from "node:fs";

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

export function split(all, jobs) {
  const n = Math.max(1, Math.min(Number(jobs) || 1, all.length));
  const out = Array.from({ length: n }, () => []);
  all.forEach((u, i) => out[i % n].push(u));
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [setFile, offs = "", jobs = "20", games = "0"] = process.argv.slice(2);
  const set = JSON.parse(readFileSync(setFile, "utf8"));
  const parts = split(units(set, offs, games), jobs);
  // The matrix GitHub reads: job indexes only.
  process.stdout.write(
    JSON.stringify({ include: parts.map((_, job) => ({ job })) }),
  );
}
