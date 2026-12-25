// Bot check on Actions: adds up the arms of one paired check (all jobs' reports, decrypted into
// <repo>/bot-reports/plans/<arm>/), uploads each switch's result to /results with the tested
// commit's own `pnpm results check`, comments the totals on the PR and posts the per-matchup
// lines to Slack #gojisim-dev (matchups and win rates stay off GitHub).
//
// node .github/bot-check/report.mjs <repo> <set.json> <offs> <id> <change> <commit> [pr]
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fingerprint } from "./fingerprint.mjs";
import { arms } from "./matrix.mjs";
import { bSettings } from "./bsettings.mjs";

const [repo, setFile, offs, id, change, commit, pr = "", shadowArg = ""] =
  process.argv.slice(2);
// Shadow mode (Paul, Dec 10, decision 896): a group-proposed rule ships on Paul's approval; its
// check is reported, not blocking, and a full-game result worse than -10 of 228 (the same share
// for another set size) is flagged for Paul.
const shadow = /^(yes|true|1)$/i.test(shadowArg);
// CHECK_DRY=1: add up and print only (no upload, no PR comment, no Slack), for a local try.
const dry = process.env.CHECK_DRY === "1";
const root = resolve(repo);
const set = JSON.parse(readFileSync(setFile, "utf8"));
const plans = join(root, "bot-reports", "plans");
const load = (arm) => {
  const dir = join(plans, arm);
  const out = {};
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir))
    if (f.endsWith(".json"))
      out[f.slice(0, -5)] = JSON.parse(readFileSync(join(dir, f), "utf8"));
  return out;
};
const on = load("on");
const offArms = arms(offs).filter((a) => a.name !== "on");
const mirror = new Set(set.matchups.filter((m) => m.mirror).map((m) => m.id));
const sw = (settings) => settings.split(",")[0].split("=")[0];
const labels = Object.entries(set.labels ?? {}).flatMap(([k, v]) => [
  "--label",
  `${k}=${v}`,
]);

// Every matchup in every arm, or nothing is posted (a timed-out job leaves gaps).
const gaps = arms(offs).flatMap((arm) => {
  const got = arm.name === "on" ? on : load(arm.name);
  return set.matchups.filter((m) => !got[m.id]).map(() => arm.name);
}).length;
if (gaps > 0) {
  console.error(`${gaps} reports missing: nothing added up or posted`);
  process.exit(1);
}

const pub = [];
const slack = [];
for (const [i, arm] of offArms.entries()) {
  // An arm that sets its switch to 1 turns on a rule that's off by default: there the arm is
  // "on" and the base is "off" (position checks of measured-off rules, Paul, Dec 2).
  const flip = /^[^,=]+=1(,|$)/.test(arm.settings);
  const [onRep, offRep] = flip ? [load(arm.name), on] : [on, load(arm.name)];
  const off = offRep;
  let a = 0;
  let b = 0;
  let ma = 0;
  let mb = 0;
  let games = 0;
  let mg = 0;
  let differ = 0;
  const rows = [];
  for (const m of set.matchups) {
    const x = onRep[m.id];
    const y = off[m.id];
    if (!x || !y) {
      rows.push(`${m.id} missing`);
      continue;
    }
    const wa = x.summary.wins.a;
    const wb = y.summary.wins.a;
    const n = x.games.length;
    // A position: the share of seeds whose first move differs between the arms. Under half, the
    // rule doesn't fire there and the position isn't counted (Paul, Dec 2).
    if (m.position) {
      const fires =
        x.games.filter((g, k) => g.first !== y.games[k]?.first).length /
        Math.max(1, n);
      const pct = `fires ${Math.round(fires * 100)}%`;
      if (fires < 0.5) {
        rows.push(`${m.id} ${wa}–${wb} (${pct}, not counted)`);
        continue;
      }
      rows.push(`${m.id} ${wa}–${wb} (${pct})`);
    }
    differ += x.games.filter(
      (g, k) =>
        g.winner !== y.games[k]?.winner || g.turns !== y.games[k]?.turns,
    ).length;
    if (mirror.has(m.id)) {
      ma += wa;
      mb += wb;
      mg += n;
    } else {
      a += wa;
      b += wb;
      games += n;
    }
    if (!m.position) rows.push(`${m.id} ${wa}–${wb}`);
  }
  // Always named, so the order can't be misread: "on" is the switch on, whichever arm that is.
  const edge = a + ma - b - mb;
  const total = `on ${a + ma} vs off ${b + mb} of ${games + mg} (${edge >= 0 ? "+" : ""}${edge})`;
  const all = games + mg;
  const line = Math.round((10 * all) / 228);
  const major =
    !set.matchups.some((m) => m.position) && all > 0 && edge < -line
      ? ` ⚠ worse than −10 of 228 (−${line} of ${all}): a major issue, for Paul`
      : "";
  const mode = shadow ? " (shadow: reported, not blocking)" : "";
  const split = mg
    ? `; non-mirror ${a} vs ${b} of ${games}, mirror ${ma} vs ${mb} of ${mg}`
    : "";
  pub.push(
    `- \`${sw(arm.settings)}\` on vs off${mode}: **${total}**${split}; ${differ} games differ.${major} Fingerprints: on \`${fingerprint(onRep)}\`, off \`${fingerprint(off)}\`.`,
  );
  slack.push(
    `• \`${sw(arm.settings)}\`${mode}: *${total}*${split}; ${differ} differ.${major}\n  ${rows.join(", ")} (per matchup: on–off)`,
  );
  if (dry) continue;
  const r = spawnSync(
    "pnpm",
    [
      "-s",
      "results",
      "check",
      "--a",
      flip ? arm.name : "on",
      "--b",
      flip ? "on" : arm.name,
      "--id",
      offArms.length > 1 ? `${id}-${i + 1}` : id,
      "--change",
      change,
      "--switch",
      sw(arm.settings),
      "--commit",
      commit.slice(0, 7),
      "--date",
      new Date().toISOString().slice(0, 10),
      ...(pr ? ["--pr", pr] : []),
      ...labels,
      "--upload",
    ],
    { cwd: root, encoding: "utf8", env: process.env },
  );
  console.log(
    `results upload for ${arm.name}: exit ${r.status} ${(r.stdout ?? "").trim().split("\n").at(-1) ?? ""}`,
  );
}

// Dec 17 (live-gain check): on the clock, each arm's head to head, seat a vs seat b, with each
// seat's searches per move, overall and per matchup (a slow runner shows up there).
if (/^(yes|true|1)$/i.test(process.env.BOT_CHECK_TIMED ?? "")) {
  for (const arm of arms(offs)) {
    const rep = arm.name === "on" ? on : load(arm.name);
    let wa = 0;
    let wb = 0;
    let n = 0;
    const seat = { a: [0, 0], b: [0, 0] };
    const rows = [];
    for (const m of set.matchups) {
      const r = rep[m.id];
      if (!r) continue;
      const s = { a: [0, 0], b: [0, 0] };
      for (const g of r.games)
        for (const side of ["a", "b"]) {
          s[side][0] += g.searches?.[side] ?? 0;
          s[side][1] += g.decisions?.[side] ?? 0;
        }
      for (const side of ["a", "b"]) {
        seat[side][0] += s[side][0];
        seat[side][1] += s[side][1];
      }
      const per = (x) => (x[1] ? Math.round(x[0] / x[1]) : 0);
      wa += r.summary.wins.a;
      wb += r.summary.wins.b;
      n += r.games.length;
      rows.push(
        `${m.id} ${r.summary.wins.a}–${r.summary.wins.b} (${per(s.a)}/${per(s.b)})`,
      );
    }
    const per = (x) => (x[1] ? Math.round(x[0] / x[1]) : 0);
    const ratio = per(seat.a)
      ? ((per(seat.b) / per(seat.a) - 1) * 100).toFixed(0)
      : "?";
    const what =
      arm.name === "on"
        ? "the default (control)"
        : `\`${arm.settings}\` on seat a`;
    pub.push(
      `- Head to head, ${what}: **seat a ${wa} vs seat b ${wb} of ${n}**; searches per move: a ${per(seat.a)}, b ${per(seat.b)} (b ${ratio >= 0 ? "+" : ""}${ratio}%).`,
    );
    slack.push(
      `• Head to head, ${what}: *seat a ${wa} vs seat b ${wb} of ${n}*; searches per move a ${per(seat.a)}, b ${per(seat.b)} (b ${ratio >= 0 ? "+" : ""}${ratio}%)\n  ${rows.join(", ")} (per matchup: a–b wins (a/b searches per move))`,
    );
  }
}

// The bot version the tested commit's build records (`apps/web/botVersion.ts`'s formula).
let version = commit.slice(0, 7);
try {
  version = execFileSync(
    "git",
    ["-C", root, "log", "-1", "--abbrev=7", "--format=%cs-%h"],
    { encoding: "utf8" },
  ).trim();
} catch {
  // No git history here: the short SHA alone.
}
const run = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
const date = process.env.BOT_CHECK_DATE;
// `b_settings` (Dec 25): named in both headers, so a result isn't read as against default bots.
const opp = bSettings();
const head = `Paired check \`${id}\` at ${commit.slice(0, 7)}, bot version \`${version}\`${date ? `, the bots' date \`${date}\`` : ""}${opp ? `, opponent seat \`${opp}\`` : ""} (GitHub Actions, [run](${run})), same seeds in both arms:`;
console.log([head, ...pub].join("\n"));
if (dry) {
  // The per-matchup lines name decks: never in an Actions log, only in a local try.
  if (!process.env.GITHUB_ACTIONS) console.log(slack.join("\n"));
  process.exit(0);
}
if (pr)
  execFileSync("gh", [
    "pr",
    "comment",
    pr,
    "--repo",
    process.env.GITHUB_REPOSITORY,
    "--body",
    [head, ...pub, "", "Per matchup: posted in Slack #gojisim-dev."].join("\n"),
  ]);
const hook = process.env.SLACK_DEV_WEBHOOK;
if (hook) {
  const text = `[Mecha] Bot check on Actions: \`${id}\`${pr ? ` (PR #${pr})` : ""} at \`${commit.slice(0, 7)}\` (bot version \`${version}\`${date ? `, date \`${date}\`` : ""}${opp ? `, opponent seat \`${opp}\`` : ""}):\n${slack.join("\n")}\n<${run}|run>`;
  const res = await fetch(hook, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });
  console.log(`slack: ${res.status}`);
}
