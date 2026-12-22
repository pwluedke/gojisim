# CLAUDE.md

## Roles

- Agent name: Mecha. Project manager: Monarch. Owner: Paul.

## Stack

- pnpm workspaces monorepo, TypeScript strict, Vitest, Playwright, ESLint.

## Planned packages

- packages/cards
- packages/engine
- packages/bot
- apps/web
- apps/server

## Engine

- Engine is pure TypeScript with seeded RNG and an action log. No UI code in packages/engine.

## Testing

- Every rules behavior gets a test that cites its Comprehensive Rules v1.2 rule number.
- Test in the pipeline, not locally, whenever the pipeline can do it (Paul, Dec 1). While working, run only the affected tests for quick feedback: `pnpm vitest related <changed files> --run` for unit tests, and the e2e specs for the screens touched (`pnpm --filter @gojisim/web exec playwright test e2e/<spec>`). Then push and let CI run the full suite; don't run it locally first.
- Paired bot checks run on GitHub Actions (`.github/workflows/bot-check.yml`, started by hand), not on the Mac. Deck lists come from gojisim-private and never reach a log or a plain artifact; the PR gets totals, Slack the per-matchup lines.
- Ship rules: a tester's idea for how the bot plays goes in on Paul's approval, built as they described it (decision 909, Paul, Dec 21). Don't test it first. Its paired check still runs and its result is stored and posted (`shadow: yes`), but doesn't decide whether it goes in or stays; CI still blocks every merge. If tester ideas conflict, say so in Slack and keep working. Other group-proposed rules (play guide, Kaiju Classroom) ship on Paul's approval under shadow mode (decisions 896 and 906): a full-game result worse than −10 of 228 or two Bad Bot! reports in a week go to Paul. Mecha's and Monarch's own bot changes keep decision 809. Every rule sits behind its own switch.
- Reading a check: the post says "on X vs off Y"; an arm that sets a switch to 1 is the "on" arm.

## Communication

- Slack: post status and questions in #gojisim-dev. Start every Slack message with "[Mecha]".
- Watch Slack yourself (#148): at the start of every session, and again whenever it isn't running, start `pnpm slack-watch` as a monitored background command, and post "[Mecha] Watching #gojisim-dev." when it starts. Each line it prints is a cue to read #gojisim-dev and act on the unchecked Monarch messages; don't wait for Paul to say "check slack".

## Git

- Working copies (Paul, Dec 11): when a PR merges, move its `gojisim-*` working copy into `~/projects/_to_delete/` (never `rm`; Paul empties it), run `git worktree prune` in the repo it belongs to, and say so in the merge follow-up post. A copy with uncommitted changes, unpushed commits or an open PR stays; push old work to a `parked/<name>` branch first.
- Never push to main without Paul's approval. Work on a branch, open a PR. PR descriptions follow `.github/pull_request_template.md` (What changed, Release notes, Decisions, Tests, the Done checklist, `Closes #N`); issues use the forms in `.github/ISSUE_TEMPLATE/`.

## Release notes

- Every PR description has a "## Release notes" section in plain words for Paul and the testers ("Nothing to try in the game." when testers see no change). Paul's push to `release` publishes them as a GitHub Release (`.github/workflows/release.yml`). PRs don't edit `docs/release-notes.md`, the archive up to #120.

## Deploys

- Paul approves, Mecha does (Paul, Dec 9): if Mecha can do a step, Mecha does it once Paul approves that action. Monarch says what's going to happen, Paul approves, Mecha does it.
- Mecha pushes `release` (`git push origin main:release`, docs/deploy.md) only after Paul approves that push, naming the commit. Railway deploys from `release`.
- Mecha sets Railway variables (`railway variables`) only after Paul approves each one, and never prints a value to a log or to Slack.
- Mecha never runs `railway up`, `railway redeploy` or other deploy commands, nor `railway config apply`, unless Paul approves that command.

## Decisions

Accepted decisions are in `docs/decisions/`, numbered in the order they were made. Before changing an area, read its file:

- `packages/engine`, ability data and rulings: `docs/decisions/engine.md`
- `packages/cards`, card data, deck lists, imports and legality: `docs/decisions/cards-and-decks.md`
- `packages/bot` and `tools/bots`: `docs/decisions/bot.md`
- `apps/web` (`/play`, `/debug`, themes, sounds): `docs/decisions/web.md`
- `apps/server`, deploys, Test Site uploads and feedback tools: `docs/decisions/server-and-feedback.md`
- Workspace setup, tooling and CI: `docs/decisions/repo-and-ci.md`

New decisions: a PR lists them under "## Decisions"; once Monarch accepts them, they go at the end of the area's file, continuing the numbering (docs/decisions/README.md).
