// #219 (Paul, Nov 5): the generated half of the system knowledge base. Writes
// docs/system/inventory.md from the code: packages, scripts, dependencies, the environment
// variables the code reads, outbound calls, and the GitHub Actions workflows. Names only: never a
// value, a webhook URL or an id. `--check` (CI) fails when the checked-in file is out of date.
//
// Only files git tracks are read, so scratch files and the private checkout never appear.
//
// node tools/system-inventory/src/inventory.mjs [--check]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const OUT = join("docs", "system", "inventory.md");

/** The files git tracks under `root`, repo-relative. */
export function trackedFiles(cwd = root) {
  return execFileSync("git", ["ls-files"], { cwd, encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .sort();
}

const CODE = /\.(ts|tsx|mjs|js|cjs|mts)$/;
const isTest = (f) =>
  /\.(test|spec)\.[a-z]+$/.test(f) ||
  /(^|\/)(e2e|test|tests|__tests__)\//.test(f);
// Not code we run: built or vendored files, and data.
const isSkipped = (f) =>
  /(^|\/)(dist|node_modules|e2e-records|fixtures)\//.test(f);

const read = (f) => readFileSync(join(root, f), "utf8");
const json = (f) => JSON.parse(read(f));
const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
const list = (xs) => (xs.length ? xs.map((x) => `\`${x}\``).join(", ") : "–");

/** Workspace packages: every tracked package.json under the workspace globs, plus the root. */
export function packages(files) {
  const globs = read("pnpm-workspace.yaml")
    .split("\n")
    .map((l) => /^\s*-\s*["']?([^"'\s]+)\/\*["']?\s*$/.exec(l)?.[1])
    .filter(Boolean);
  return files
    .filter((f) => {
      const parts = f.split("/");
      return (
        parts.length === 3 &&
        parts[2] === "package.json" &&
        globs.includes(parts[0])
      );
    })
    .map((f) => ({ dir: dirname(f), pkg: json(f) }));
}

/** Environment variables read by code: name → files. */
export function envVars(files, readFile = read) {
  const found = new Map();
  const add = (name, f) => {
    if (!found.has(name)) found.set(name, new Set());
    found.get(name).add(f);
  };
  const patterns = [
    /process\.env\.([A-Z][A-Z0-9_]{2,})/g,
    /process\.env\[\s*["']([A-Z][A-Z0-9_]{2,})["']\s*\]/g,
    /\benv\[\s*["']([A-Z][A-Z0-9_]{2,})["']\s*\]/g,
    /\benv\.([A-Z][A-Z0-9_]{2,})\b/g,
  ];
  for (const f of files) {
    if (!CODE.test(f) || isTest(f) || isSkipped(f)) continue;
    const text = readFile(f);
    for (const p of patterns) for (const m of text.matchAll(p)) add(m[1], f);
  }
  return [...found]
    .map(([name, set]) => ({ name, files: [...set].sort() }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Outbound hosts named in code (https URLs): host → files. Local and example hosts left out. */
export function outbound(files, readFile = read) {
  const found = new Map();
  for (const f of files) {
    if (!CODE.test(f) || isTest(f) || isSkipped(f)) continue;
    for (const m of readFile(f).matchAll(
      /https:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi,
    )) {
      const host = m[1].toLowerCase();
      if (/(^|\.)(localhost|example\.(com|org)|[a-z.]*\.invalid)$/.test(host))
        continue;
      if (!found.has(host)) found.set(host, new Set());
      found.get(host).add(f);
    }
  }
  return [...found]
    .map(([host, set]) => ({ host, files: [...set].sort() }))
    .sort((a, b) => a.host.localeCompare(b.host));
}

/** A workflow's name, triggers, schedules, inputs and secret names (a light read of the YAML). */
export function workflow(text) {
  const lines = text.split("\n");
  const name =
    /^name:\s*(.+)$/m.exec(text)?.[1]?.replace(/^["']|["']$/g, "") ?? "";
  const triggers = [];
  const inputs = [];
  let inOn = false;
  let inInputs = false;
  for (const line of lines) {
    if (/^on:\s*$/.test(line)) {
      inOn = true;
      continue;
    }
    const inline = /^on:\s*\[?([^\]#]+)\]?/.exec(line);
    if (inline && !/^on:\s*$/.test(line)) {
      triggers.push(
        ...inline[1]
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      );
      continue;
    }
    if (inOn && /^\S/.test(line)) inOn = false;
    if (!inOn) continue;
    const t = /^ {2}([a-z_]+):/.exec(line);
    if (t) {
      triggers.push(t[1]);
      inInputs = false;
    }
    if (/^ {4}inputs:\s*$/.test(line)) inInputs = true;
    else if (/^ {4}\S/.test(line)) inInputs = false;
    const i = inInputs && /^ {6}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (i) inputs.push(i[1]);
  }
  const crons = [...text.matchAll(/cron:\s*["']([^"']+)["']/g)].map(
    (m) => m[1],
  );
  const secrets = [
    ...new Set(
      [...text.matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]),
    ),
  ]
    .filter((s) => s !== "GITHUB_TOKEN")
    .sort();
  return { name, triggers, crons, inputs, secrets };
}

/** The inventory as Markdown. Deterministic: everything sorted, no dates. */
export function render(files) {
  const out = [];
  const push = (...l) => out.push(...l);
  push(
    "# System inventory",
    "",
    "<!-- Generated by `pnpm system-inventory` (tools/system-inventory). Don't edit by hand: CI fails when it's out of date. -->",
    "",
    "The generated half of the system knowledge base (#219): what the code itself says. Names only, never values. The hand-written half, who does what and how the pieces connect, is `docs/system/map.md`.",
    "",
  );

  const rootPkg = json("package.json");
  const pkgs = packages(files);
  const names = new Set(pkgs.map((p) => p.pkg.name));

  push(
    "## Packages",
    "",
    "| Package | Folder | Exports | Uses (workspace) |",
    "| --- | --- | --- | --- |",
  );
  for (const { dir, pkg } of pkgs.sort((a, b) =>
    a.pkg.name.localeCompare(b.pkg.name),
  )) {
    const exp = pkg.exports
      ? typeof pkg.exports === "string"
        ? ["."]
        : Object.keys(pkg.exports)
      : pkg.main
        ? ["."]
        : [];
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
      .filter((d) => names.has(d))
      .sort();
    push(`| \`${pkg.name}\` | \`${dir}\` | ${list(exp)} | ${list(deps)} |`);
  }
  push("");

  push(
    "## Scripts",
    "",
    "### Root (`pnpm <script>`)",
    "",
    "| Script | Runs |",
    "| --- | --- |",
  );
  for (const [s, cmd] of Object.entries(rootPkg.scripts ?? {}).sort(
    ([a], [b]) => a.localeCompare(b),
  ))
    push(`| \`${s}\` | \`${cell(cmd)}\` |`);
  push("");
  for (const { pkg } of pkgs.sort((a, b) =>
    a.pkg.name.localeCompare(b.pkg.name),
  )) {
    const scripts = Object.entries(pkg.scripts ?? {}).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    if (scripts.length === 0) continue;
    push(`### \`${pkg.name}\``, "", "| Script | Runs |", "| --- | --- |");
    for (const [s, cmd] of scripts) push(`| \`${s}\` | \`${cell(cmd)}\` |`);
    push("");
  }

  push(
    "## Dependencies",
    "",
    "Outside packages only (workspace packages are under Packages).",
    "",
  );
  const deps = new Map();
  const note = (dep, version, who, dev) => {
    if (names.has(dep)) return;
    if (!deps.has(dep))
      deps.set(dep, {
        versions: new Set(),
        runtime: new Set(),
        dev: new Set(),
      });
    const d = deps.get(dep);
    d.versions.add(version);
    (dev ? d.dev : d.runtime).add(who);
  };
  for (const [d, v] of Object.entries(rootPkg.devDependencies ?? {}))
    note(d, v, "root", true);
  for (const [d, v] of Object.entries(rootPkg.dependencies ?? {}))
    note(d, v, "root", false);
  for (const { pkg } of pkgs) {
    for (const [d, v] of Object.entries(pkg.dependencies ?? {}))
      note(d, v, pkg.name, false);
    for (const [d, v] of Object.entries(pkg.devDependencies ?? {}))
      note(d, v, pkg.name, true);
  }
  push(
    "| Dependency | Version | Runtime in | Dev in |",
    "| --- | --- | --- | --- |",
  );
  for (const [d, info] of [...deps].sort(([a], [b]) => a.localeCompare(b)))
    push(
      `| \`${d}\` | ${[...info.versions]
        .sort()
        .map((v) => `\`${v}\``)
        .join(
          ", ",
        )} | ${list([...info.runtime].sort())} | ${list([...info.dev].sort())} |`,
    );
  push("");

  push(
    "## Environment variables",
    "",
    "Every variable the code reads (tests left out), by name only, and the files that read it. Values live in Railway, GitHub secrets or the developer's shell, never in the repo.",
    "",
    "| Variable | Read in |",
    "| --- | --- |",
  );
  for (const { name, files: fs } of envVars(files))
    push(`| \`${name}\` | ${list(fs)} |`);
  push("");

  push(
    "## Outbound calls",
    "",
    "Every outside host the code names in a URL (tests left out), and where. Webhook and API addresses that live in variables are under Environment variables (`*_WEBHOOK*`, `*_TOKEN`, ...).",
    "",
    "| Host | In |",
    "| --- | --- |",
  );
  for (const { host, files: fs } of outbound(files))
    push(`| \`${host}\` | ${list(fs)} |`);
  push("");

  push(
    "## GitHub Actions workflows",
    "",
    "| Workflow | File | Triggers | Schedule (UTC) | Inputs | Secrets (names) |",
    "| --- | --- | --- | --- | --- | --- |",
  );
  for (const f of files.filter((f) =>
    /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f),
  )) {
    const w = workflow(read(f));
    push(
      `| ${cell(w.name)} | \`${f}\` | ${list(w.triggers)} | ${list(w.crons)} | ${list(w.inputs)} | ${list(w.secrets)} |`,
    );
  }
  push("");
  return out.join("\n");
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const text = render(trackedFiles());
  const path = join(root, OUT);
  if (process.argv.includes("--check")) {
    const now = existsSync(path) ? readFileSync(path, "utf8") : "";
    if (now !== text) {
      console.error(
        `${OUT} is out of date: \`git add\` any new files (it reads only tracked ones), run \`pnpm system-inventory\` and commit it.`,
      );
      process.exit(1);
    }
    console.log(`${OUT} is up to date.`);
  } else {
    writeFileSync(path, text);
    console.log(`wrote ${OUT}`);
  }
}
