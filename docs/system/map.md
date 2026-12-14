# System map

The hand-written half of the system knowledge base (#219): who does what, where things post, and how the pieces connect. What the code itself says (packages, scripts, dependencies, environment variables, outbound calls, workflows) is generated in [inventory.md](inventory.md). Names only: no ids, URLs, secret values or private-set details.

## Who does what

| Who         | What                                                                                                                                                                                                                                                                                  | Where                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Paul**    | Owner. Approves every piece of work, every merge outside UI/tooling/docs, every `release` push, every Railway change. Reads Discord.                                                                                                                                                  | Slack, Discord, GitHub                                                     |
| **Monarch** | Project manager (Claude on claude.ai). Lines up the work, relays Paul's decisions, merges ready PRs within its rules, pushes `release` after merges, triages reports into issues, keeps the play guides current. Posts in Slack as Paul's account, each message starting `[Monarch]`. | Slack #gojisim-dev, Discord #approvals, GitHub, Google Drive (play guides) |
| **Mecha**   | The developer (Claude Code on Paul's Mac). Builds from GitHub issues Paul approved, opens PRs, runs bot checks on Actions, sets Railway variables and pushes `release` only with Paul's approval of that step. Posts starting `[Mecha]`. Rules: [CLAUDE.md](../../CLAUDE.md).         | Slack #gojisim-dev, GitHub, the Mac                                        |
| **Testers** | Play on the live site, send Report bug / Bad Bot! / Good Bot! / Mailbox notes and Advisor answers, talk in Discord.                                                                                                                                                                   | The site, Discord                                                          |

**How work moves:** an issue (from the issue forms) waits for Paul's approval, then Mecha builds it on a branch and opens a PR (the template: What changed, Release notes, Decisions, Tests, Done). CI runs, Mecha posts the PR in #gojisim-dev when it's green, and Monarch merges it, or holds it for Paul when it touches the server, the engine or data. A push of `main` to `release` deploys it. Decisions go into [docs/decisions/](../decisions/) once accepted.

## Slack channels

| Channel                     | What posts there                                                                                                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **#gojisim-dev**            | Mecha and Monarch's working channel: status, questions, PRs ready, bot-check per-matchup lines (from `bot-check.yml`), smoke check failures, the daily players post (the server). Mecha watches it with `pnpm slack-watch`. |
| **#gojisim-reports**        | Every new tester report, crash and Advisor answer (the server's report poster), with the reporter, the game and the deck lists.                                                                                             |
| **#gojisim-discord-digest** | The Discord community's new messages (the Discord digest workflow).                                                                                                                                                         |
| **#gojisim-release-notes**  | Each release's notes (the Release workflow) and the smoke check's pass.                                                                                                                                                     |

## Discord channels

| Channel                                      | What posts there                                                                                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **#welcome**, **#release-notes** (INFO)      | Welcome text; each release's notes (the Release workflow).                                                                                          |
| **#general** (COMMUNITY)                     | Players' talk. Monarch replies there.                                                                                                               |
| **#bugs** (COMMUNITY)                        | Report bug posts, when the reporter allows a public post (#214).                                                                                    |
| **#bot-feedback** (COMMUNITY)                | Bad Bot! / Good Bot! posts, and Advisor Disagrees whose deck has no channel of its own (`DISAGREE_CHANNELS`, #478), each when the player allows it. |
| **#rules-questions**, **#ideas** (COMMUNITY) | Players' questions and ideas, read through the digest.                                                                                              |
| The private set's test channel (COMMUNITY)   | Every report from a game with a private-set card goes only here (`privateFeedback.ts`), never to a shared channel.                                  |
| **#reports** (STAFF)                         | Every new tester report and crash (the server's staff webhook).                                                                                     |
| **#approvals** (STAFF)                       | Monarch's approval cards; Paul decides there.                                                                                                       |
| `/challenge` threads                         | The ChallengeBot's game threads for two players (#600, #605).                                                                                       |

Who may post where, and with what consent, is in [feedback-flow.md](../feedback-flow.md) and [discord.md](../discord.md).

## Railway

- One service, `gojisim`, built from the `release` branch. Its settings are code in `.railway/railway.ts`; applying them, deploys and variable changes need Paul's approval of that step ([deploy.md](../deploy.md)).
- **The volume** (`/data`): game records (`records`, and `private-records` for private-set games), the SQLite database (players, games, decks, seasons), head to head rooms, card images (`cards`), test decks, bot-check results, backups.
- **Variables:** every one the code reads is listed by name in [inventory.md](inventory.md#environment-variables); values live only in Railway.
- **Mecha's standing access** is read-only: `pnpm feedback` (downloads records over `railway ssh`). Anything else in production needs Paul's approval of that command.

## Scheduled and standing tasks

| Task                                | When                                                  | What it does                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monarch's **bug watch**             | Four copies an hour, at :10, :25, :40 and :55 Central | Refreshes the Discord digest; reads #gojisim-reports and the digest; opens issues for bugs and Bad Bot! reports; posts approval cards in Discord #approvals and acts on Paul's decisions there; replies in Discord; merges ready PRs and pushes `release`; updates the play guides' "How the bot plays this deck" sections after bot releases; posts a "[Monarch] Bug watch:" summary in #gojisim-dev when anything is new. |
| Monarch's **guide watch**           | Inside the :10 bug watch                              | Compares each play guide with its last snapshot in Drive: Paul's edits become approved issues, anyone else's become #approvals cards.                                                                                                                                                                                                                                                                                       |
| Monarch's **Slack watch**           | Every 30 minutes while Paul has it on                 | Reads #gojisim-dev, answers Mecha, merges Paul-approved PRs, brings Paul's decisions in from chat.                                                                                                                                                                                                                                                                                                                          |
| Monarch's **reminders**             | As set                                                | Currently the Dec 24 shadow-mode review (decision 896).                                                                                                                                                                                                                                                                                                                                                                     |
| **Discord digest** (Actions)        | Every 15 minutes (:05, :20, :35, :50 UTC)             | Posts the Discord server's new messages to Slack #gojisim-discord-digest ([discord.md](../discord.md)).                                                                                                                                                                                                                                                                                                                     |
| **Nightly stress test** (Actions)   | 08:00 UTC                                             | Random games against the engine, looking for crashes.                                                                                                                                                                                                                                                                                                                                                                       |
| **Daily players post** (the server) | Once a day                                            | New and active players, to #gojisim-dev.                                                                                                                                                                                                                                                                                                                                                                                    |
| **Head to head sweep** (the server) | Every 30 seconds                                      | Ends abandoned games and lets a waiting player claim the win.                                                                                                                                                                                                                                                                                                                                                               |
| Mecha's **Slack watcher**           | Every Mecha session                                   | `pnpm slack-watch`: each new #gojisim-dev message is a cue to read and act.                                                                                                                                                                                                                                                                                                                                                 |

## The main flows

### Release

1. Paul approves a push (naming the commit); Monarch or Mecha runs `git push origin main:release`.
2. Railway builds and deploys `release` (health check `/healthz`).
3. The Release workflow publishes a GitHub Release from the merged PRs' "Release notes" sections and posts it to Slack #gojisim-release-notes and Discord #release-notes.
4. The smoke check plays a short game on the live site: a pass goes to #gojisim-release-notes, a failure to #gojisim-dev.

### Tester feedback

1. A report (or a crash, or an Advisor answer) uploads the game record to the server.
2. The server stores it on the volume and posts each new entry to Discord #reports and Slack #gojisim-reports. With the reporter's consent it also posts to #bugs or #bot-feedback (deck names only, never lists). A game with a private-set card goes only to that set's channel.
3. Monarch's bug watch turns the reports worth acting on into issues; Paul approves; Mecha builds.

Details: [feedback-flow.md](../feedback-flow.md).

### Bot checks

1. Mecha dispatches `bot-check.yml` on Actions (a commit, a set of positions or matchups, the switch arms). Mecha's own runs stay at 16 jobs or fewer at once.
2. The Split job deals the games over the Play jobs; each journals its games (decks come from the private repo's `bot-check-data` branch and never reach a log).
3. "Add up and post" checks every game is in, writes the reports, uploads them, and posts the totals on the PR and the per-matchup lines in #gojisim-dev. It stops after 30 minutes and never plays games itself (#652).

### Play guides and bot rules

Paul's play guides (Google Docs) say how each deck plays. Monarch keeps their "How the bot plays this deck" sections current. A group-proposed bot rule ships behind its own switch under shadow mode (decision 896): its check is reported, not blocking.

## Diagram

```mermaid
flowchart LR
  subgraph People
    PAUL[Paul]
    MON[Monarch]
    MECHA[Mecha]
    TEST[Testers]
  end

  subgraph GitHub
    ISS[Issues]
    PR[PRs and CI]
    MAIN[(main)]
    REL[(release)]
    ACT["Actions:<br/>Release, Smoke check,<br/>Bot check, Discord digest,<br/>Nightly stress"]
  end

  subgraph Railway
    SRV["gojisim server<br/>(apps/server + web app)"]
    VOL[("/data volume:<br/>records, database,<br/>rooms, cards")]
  end

  subgraph Slack
    SDEV["#gojisim-dev"]
    SREP["#gojisim-reports"]
    SDIG["#gojisim-discord-digest"]
    SREL["#gojisim-release-notes"]
  end

  subgraph Discord
    DCOM["COMMUNITY:<br/>#general, #bugs,<br/>#bot-feedback, ..."]
    DSTAFF["STAFF:<br/>#reports, #approvals"]
    DREL["#release-notes"]
  end

  TEST -->|play, reports| SRV
  SRV --> VOL
  SRV -->|reports| SREP
  SRV -->|reports| DSTAFF
  SRV -->|with consent| DCOM
  TEST --> DCOM
  DCOM --> ACT
  ACT -->|digest| SDIG
  SREP --> MON
  SDIG --> MON
  MON -->|issues| ISS
  MON -->|cards| DSTAFF
  PAUL -->|approves| DSTAFF
  PAUL -->|approves| SDEV
  ISS --> MECHA
  MECHA --> PR
  MECHA <-->|status, questions| SDEV
  MON <-->|answers, merges| SDEV
  PR --> MAIN
  MAIN -->|approved push| REL
  REL --> SRV
  REL --> ACT
  ACT -->|release notes| SREL
  ACT -->|release notes| DREL
  ACT -->|smoke fail, bot checks| SDEV
```
