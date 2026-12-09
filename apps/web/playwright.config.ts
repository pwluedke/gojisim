import { defineConfig, devices } from "@playwright/test";

const PORT = 5179;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // CI runs the specs in 3 shards; each keeps a blob report, merged into one HTML report when a
  // shard fails (ci.yml).
  reporter: process.env.CI ? [["github"], ["blob"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Card animations and sound are off in every spec unless it says otherwise (M5f): the m5f spec
    // tests animations, sound.spec.ts the sounds.
    storageState: "e2e/animation-off.json",
    // #564: a test that fails keeps a trace of its first retry (network, console, page snapshots),
    // in the shard's blob report.
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // #564 (Paul, Dec 6): the built app, served by `vite preview` with the dev server's routes
    // (vite.config.ts), not the dev server: a page there loads its ~700 modules one by one, which
    // made the slow specs flaky. Built in development mode, so the dev-only parts the specs use
    // (the dev sign-in, a Meta deck's bot results) stay in; the production build has its own
    // specs (`e2e-prod/`). The build reads the `VITE_` variables below.
    command: `pnpm exec vite build --mode development && pnpm exec vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    // The build first: up to 3 minutes before the server answers.
    timeout: 180_000,
    // On CI the build's and the server's messages go into the job log; locally they stay out of
    // the list reporter.
    stdout: process.env.CI ? "pipe" : "ignore",
    // Uploads (M13b) go to a gitignored folder the specs read, never the repository's records/.
    env: {
      RECORDS_DIR: "e2e-records",
      // M9b: head to head rooms, in a gitignored folder.
      H2H_ROOMS_DIR: "e2e-rooms",
      // M9b: a 4-second claim time, so a spec can claim the win (the deployed server: 5 minutes).
      H2H_CLAIM_MS: "4000",
      // #123: every worker uploads from one IP to this one server; production keeps 30 a minute.
      GOJISIM_UPLOADS_PER_MINUTE: "1000",
      // #134: the What's new tag comes from a path the specs route, never GitHub's API.
      VITE_RELEASES_API: "/__e2e/releases/latest",
      // #600: a test-only key for the signed Discord challenges in `challenge.spec.ts` (its
      // private half is in the spec; it signs nothing anywhere else).
      DISCORD_PUBLIC_KEY:
        "28f16bcac2fc60ba0e0bcc582856c191dc8112806c3a8a51061e8adceda50016",
      // Not a production server: the dev sign-in refuses to mount with NODE_ENV=production.
      NODE_ENV: "development",
    },
  },
});
