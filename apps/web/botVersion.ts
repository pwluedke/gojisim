import { execFileSync } from "node:child_process";

/**
 * The bot's version for this build (`BOT_VERSION`, #365), from the commit instead of a line each
 * bot PR edits (which made every pair of bot PRs conflict): `<commit date>-<short SHA>`, e.g.
 * `2026-12-02-4b11814`. Without git (a Railway build may have no `.git`), Railway's
 * `RAILWAY_GIT_COMMIT_SHA` with the build's date; with neither, `dev`.
 */
export function botVersion(
  env: NodeJS.ProcessEnv = process.env,
  gitLog: () => string = () =>
    execFileSync("git", ["log", "-1", "--abbrev=7", "--format=%cs-%h"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }),
  today: () => string = () => new Date().toISOString().slice(0, 10),
): string {
  try {
    const v = gitLog().trim();
    if (/^\d{4}-\d{2}-\d{2}-[0-9a-f]{7,}$/.test(v)) return v;
  } catch {
    // No git here: the deploy's commit below.
  }
  const sha = env["RAILWAY_GIT_COMMIT_SHA"];
  if (sha) return `${today()}-${sha.slice(0, 7)}`;
  return "dev";
}
