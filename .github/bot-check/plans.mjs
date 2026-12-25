// Bot check: one `bots-plan` file per arm, every matchup of the set in it, written the same way
// by each play job and by the report job (so they journal and report to the same places).
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { arms, units } from "./matrix.mjs";
import { bSettings } from "./bsettings.mjs";

/** Writes <repo>/bot-reports/check-plans/<arm>.json; returns { arm: file }. */
export function writePlans(repo, set, deckRoot, offs, seed, games) {
  const root = resolve(repo);
  const decks = resolve(deckRoot);
  const deck = (d) => {
    const [file, name] = d.split("#");
    return `${join(decks, file)}#${name}`;
  };
  const work = join(root, "bot-reports", "check-plans");
  mkdirSync(work, { recursive: true });
  const all = units(set, offs, games);
  const files = {};
  // Dec 17 (live-gain check): `BOT_CHECK_TIMED=yes` plays on the clock (each bot's own time cap)
  // instead of fixed search counts; `BOT_CHECK_LEVEL` sets both bots' level (e.g. 100, live Level
  // 100, instead of the Hard preset). Both come from the workflow's inputs, for every job.
  const timed = /^(yes|true|1)$/i.test(process.env.BOT_CHECK_TIMED ?? "");
  const level = (process.env.BOT_CHECK_LEVEL ?? "").trim();
  // `b_settings` (Dec 25): seat b's settings in every arm; empty leaves seat b as before.
  const b = bSettings();
  const withLevel = (settings) =>
    [level ? `difficulty=${level}` : "", settings ?? ""]
      .filter(Boolean)
      .join(",");
  for (const arm of arms(offs)) {
    const plan = {
      name: arm.name,
      // The same defaults as the Mac's check plans: Hard against Hard, no clock (tries, not
      // seconds), the seed `<seed>-<matchup id>` per matchup.
      defaults: {
        a: "hard",
        b: "hard",
        seed,
        workers: 4,
        deterministic: !timed,
        // Dec 4: the bots' today for every game (`BOT_CHECK_DATE`, set by the workflow's plan job).
        ...(process.env.BOT_CHECK_DATE
          ? { date: process.env.BOT_CHECK_DATE }
          : {}),
      },
      matchups: all
        .filter((u) => u.arm === arm.name)
        .map((u) => ({
          id: u.matchup.id,
          // A position check's entry names a record (in the private data, beside `decks/`) and
          // the move it's cut before; a matchup names two decks.
          ...(u.matchup.position
            ? {
                position: join(decks, "..", u.matchup.position),
                at: u.matchup.at,
              }
            : { aDeck: deck(u.matchup.aDeck), bDeck: deck(u.matchup.bDeck) }),
          games: u.matchup.games,
          ...(withLevel(u.settings)
            ? { aSettings: withLevel(u.settings) }
            : {}),
          ...(withLevel(b) ? { bSettings: withLevel(b) } : {}),
        })),
    };
    const file = join(work, `${arm.name}.json`);
    writeFileSync(file, JSON.stringify(plan, null, 2));
    files[arm.name] = file;
  }
  return files;
}
