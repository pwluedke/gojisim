// Bot check: one hash per arm over every game's winner and turns, matchup by matchup (sorted by
// id). Two runs of the same check (the Mac and Actions, say) match game for game when their
// hashes do. It names no deck and no matchup, so it can go on GitHub.
//
// node .github/bot-check/fingerprint.mjs <plan reports folder>   (e.g. bot-reports/plans/wpp-on)
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function fingerprint(reports) {
  const h = createHash("sha256");
  for (const id of Object.keys(reports).sort())
    h.update(
      `${id}:${reports[id].games.map((g) => `${g.winner}/${g.turns}`).join(",")};`,
    );
  return h.digest("hex").slice(0, 16);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2];
  const reports = {};
  for (const f of readdirSync(dir))
    if (f.endsWith(".json"))
      reports[f.slice(0, -5)] = JSON.parse(readFileSync(join(dir, f), "utf8"));
  console.log(fingerprint(reports));
}
