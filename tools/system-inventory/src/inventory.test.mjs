import { describe, expect, it } from "vitest";
import {
  envVars,
  outbound,
  render,
  trackedFiles,
  workflow,
} from "./inventory.mjs";

/** #219: the generated inventory's readers, on small inputs. */
describe("#219 system inventory", () => {
  const files = {
    "apps/server/src/a.ts":
      'const x = process.env.SESSION_SECRET; const y = process.env["SITE_URL"]; fetch("https://discord.com/api/v10/x"); fetch("https://localhost:3000")',
    "tools/x/src/b.mjs":
      'const t = env["SLACK_WATCH_TOKEN"]; const u = env.RESULTS_URL;',
    "apps/server/src/a.test.ts":
      "process.env.ONLY_IN_TESTS; https://test.example.org",
    "apps/web/dist/c.js": "process.env.BUILT_ONLY",
    "docs/readme.md": "process.env.NOT_CODE",
  };
  const read = (f) => files[f];
  const names = Object.keys(files);

  it("environment variables: names and the code files that read them, never tests, builds or docs", () => {
    expect(envVars(names, read)).toEqual([
      { name: "RESULTS_URL", files: ["tools/x/src/b.mjs"] },
      { name: "SESSION_SECRET", files: ["apps/server/src/a.ts"] },
      { name: "SITE_URL", files: ["apps/server/src/a.ts"] },
      { name: "SLACK_WATCH_TOKEN", files: ["tools/x/src/b.mjs"] },
    ]);
  });

  it("outbound calls: hosts only (no paths), local and example hosts left out", () => {
    expect(outbound(names, read)).toEqual([
      { host: "discord.com", files: ["apps/server/src/a.ts"] },
    ]);
  });

  it("a workflow: its triggers, schedules, inputs and secret names (never GITHUB_TOKEN)", () => {
    const yaml = [
      "name: Discord digest",
      "on:",
      "  schedule:",
      '    - cron: "5,20 * * * *"',
      "  workflow_dispatch:",
      "    inputs:",
      "      hours:",
      "        description: x",
      "jobs:",
      "  d:",
      "    steps:",
      "      - run: x",
      "        env:",
      "          A: ${{ secrets.DISCORD_BOT_TOKEN }}",
      "          B: ${{ secrets.GITHUB_TOKEN }}",
    ].join("\n");
    expect(workflow(yaml)).toEqual({
      name: "Discord digest",
      triggers: ["schedule", "workflow_dispatch"],
      crons: ["5,20 * * * *"],
      inputs: ["hours"],
      secrets: ["DISCORD_BOT_TOKEN"],
    });
    expect(workflow("name: CI\non: [push, pull_request]\n").triggers).toEqual([
      "push",
      "pull_request",
    ]);
  });

  it("the real inventory is deterministic and holds no value-like strings (URLs with paths, long ids)", () => {
    const tracked = trackedFiles();
    const text = render(tracked);
    expect(render(tracked)).toBe(text);
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/\b\d{17,20}\b/);
    // Dec 14: no versions, so a Dependabot bump doesn't make the file stale.
    expect(text).not.toMatch(/\| `\^?~?\d+\.\d+/);
  });
});
