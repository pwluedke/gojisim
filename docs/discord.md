# Discord digest

Hourly through the day, a GitHub Action (`.github/workflows/discord-digest.yml`, #140, #148) reads every category of the GojiSim Discord server with Paul's bot and posts the last 3 hours to Slack **#gojisim-discord-digest**. Monarch reads it there, alongside the in-app reports.

- **What it reads:** every text, announcement and forum channel in every category, STAFF and INFO included (Paul, Nov 15; it was COMMUNITY only), plus any outside a category, and their threads (active ones, plus public threads archived in the window). A channel the bot's role can't see is skipped and counted in the log. The digest only ever sends GET requests, so it never posts to Discord.
- **What it posts:** grouped by category (its name as a heading, in Discord's order), then one section per channel (its id beside its name, and each thread's id beside it, Paul, Nov 15), each message with its author, time (UTC), its direct link (`https://discord.com/channels/<server>/<channel or thread>/<message>`, a thread reply's inside its thread) and text. A reply sits under its parent's author and first 80 characters, and attachments are links. Mentions and custom emoji show as names (`tools/discord-notes`' cleaning). Long days are split across several Slack messages. A day with nothing new posts nothing.
- **#approvals decisions (Paul, Nov 15):** a first section lists every card the bot posted in #approvals in the last 14 days that Paul reacted to with :white_check_mark: or :x: (his reactions only, read through the reactions endpoint), with the card's link, its first line (the R-id) and the decision. Each card is listed once; its id is kept in the cache for 15 days.
- **What the log shows:** the repo is public, so the run's log has counts only (channels, categories, threads, messages, channels skipped, Slack messages sent), never message text, names, the token or the webhook.
- **When:** every 15 minutes, all day, at :05, :20, :35 and :50 UTC (Paul, Nov 13; hourly in the day before), so the hourly bug watch sees Discord replies within about an hour. Each run reads the last 3 hours plus a 10-minute overlap, so a late run misses nothing, and skips the Discord messages already posted (their ids are kept in the Actions cache, never committed). **Actions → Discord digest → Run workflow** runs it now, with `hours` to read further back (up to 336, two weeks); messages already posted are still skipped.

## One-time setup (Paul)

Until all three are set, each run logs a warning and posts nothing.

**1. The bot**

1. Go to discord.com/developers/applications and open your bot's application (or **New Application**, then **Bot**).
2. **Bot → Privileged Gateway Intents:** turn on **Message Content Intent**. Without it, Discord returns messages with empty text.
3. **Bot → Reset Token**, then copy the token.
4. **OAuth2 → URL Generator:** scope `bot`, with the permissions **View Channels** and **Read Message History** only. Open the URL and add the bot to the GojiSim server.
5. In the server, give the bot's role **View Channels** and **Read Message History** in every category the digest should read: COMMUNITY, STAFF, INFO and Deck Guides (Paul, Nov 15). A category it can't see is skipped, not an error.

**2. The server id**

Discord → **User Settings → Advanced → Developer Mode** on, then right-click the GojiSim server's icon → **Copy Server ID**.

**3. The Slack webhook**

api.slack.com/apps → the existing GojiSim Slack app → **Incoming Webhooks → Add New Webhook to Workspace** → pick **#gojisim-discord-digest**, then copy the URL.

**4. On GitHub:** the `gojisim` repo → **Settings → Secrets and variables → Actions**:

- **Secrets → New repository secret:** `DISCORD_BOT_TOKEN` (the token from step 1) and `SLACK_DIGEST_WEBHOOK` (the URL from step 3).
- **Variables → New repository variable:** `DISCORD_GUILD_ID` (the server id from step 2; not secret).

Then **Actions → Discord digest → Run workflow** to check: the log should say how many channels, threads and messages it read, and #gojisim-discord-digest gets the digest if there were any.

Treat the token and the webhook like passwords. If one leaks, reset the bot token (step 1.3) or delete the webhook and make a new one, then replace the secret.

# Posting to Discord

Paul posts to the GojiSim Discord from GitHub (`.github/workflows/discord-post.yml`) through the bot, named **Monarch** (Paul, Nov 15): to **#bugs** by default, or to any channel or thread with `channel_id`. For #bugs, the bot posts to the webhook's own channel, and the webhook is only the fallback when the bot post fails. It's run by hand only; nothing else triggers it.

- **How:** the `gojisim` repo → **Actions → Discord post → Run workflow**, with:
  - `message`: the text, up to 2,000 characters (Discord's limit, counting a reply link). Tag a user as `<@id>`.
  - `reply_to` (optional): the id of the #bugs message it answers. Right-click the message → **Copy Message ID**, with Developer Mode on. A webhook can't thread-reply in a text channel, so the post starts with a link to that message instead (`↪ Re: https://discord.com/channels/…`).
  - `mentions` (optional): the Discord user ids the message tags, comma-separated (Paul, Nov 12). Only they are pinged, and each one must appear in the text as `<@id>`. The in-app reports in Slack #gojisim-reports show a signed-in reporter's id (`from Ian (id …)`).
  - `edit_id` (optional): the id of a message this webhook posted, to edit it (new text and mentions) instead of posting. Only the webhook's own messages can be edited; with `channel_id`, the bot's own messages in that channel or thread.
  - `reactions` (optional, Paul, Nov 15): reactions the bot adds to its own new message, comma-separated: `white_check_mark`, `x`, or the emoji themselves (`white_check_mark,x` for an #approvals card, so Paul only has to click). Only through the bot; an edit adds none.
  - `channel_id` (optional, Paul, Nov 15): a channel or thread id (right-click → **Copy Channel ID**). The message goes there through the bot (`DISCORD_BOT_TOKEN`), with no webhook fallback (the webhook only reaches #bugs). Without it, the bot posts to #bugs, falling back to the webhook if the bot post fails. Through the bot, `reply_to` is a real Discord reply; through the webhook, a link line.
- **The message id:** a post waits for Discord's answer, and the run's summary shows the new message's id, for a later `edit_id`.
- **Mentions:** `@everyone` and roles are never pinged, and users only when listed in `mentions` (`allowed_mentions` lists those ids alone).
- **What the log shows:** the repo is public, so the run's log shows only Discord's HTTP status and the message id (with `channel_id`, also the channel id), never the message, the webhook URL or the bot token. The text isn't in the step's environment (which Actions prints); the script reads it from the run's dispatch inputs. A status that isn't 2xx fails the run. The code is `tools/discord-notes/src/post.ts` (`pnpm discord-post`).
- **Setup (done):** #bugs → **Edit Channel → Integrations → Webhooks → New Webhook**, copy its URL, and store it as the repo secret `DISCORD_BUGS_WEBHOOK` (**Settings → Secrets and variables → Actions**). Treat it like a password: if it leaks, delete the webhook, make a new one and replace the secret.
- **Setup for `channel_id` (Paul):** the bot uses the digest's `DISCORD_BOT_TOKEN` secret. Its role needs **Send Messages** and **Send Messages in Threads** (and **View Channels**) in the channels Monarch answers in, plus **Add Reactions** in #approvals; the digest's own reading needs only View Channels and Read Message History.

## `/challenge` (#600)

A player types `/challenge player:@someone` (optional `type`: Casual or Tournament) in the GojiSim server, or in a DM where they've installed the app. The bot posts "@challenger challenges @someone" with **Accept** and **Decline**. Only the named player's clicks count. Accept makes a link-only online game for the two of them, and the message shows a **Play** link to `/online/<id>`. Each player signs in with Discord there, picks a deck and plays; nobody else can take a seat. Decline, or no answer in 30 minutes, closes the challenge.

It runs on Discord's HTTP interactions endpoint, `POST /api/discord/interactions` on the app server, with no gateway connection. Each request's signature is checked against the app's public key, and a bad one gets 401. Without `DISCORD_PUBLIC_KEY` and `DISCORD_BOT_TOKEN` the route answers 404 and the rest of the server is unchanged. Open challenges are kept in memory, so a restart closes them; their buttons then say so.

### Setup (Paul, once)

`/challenge` runs as its own Discord app, **ChallengeBot** (Paul, Dec 10), separate from the sign-in app (which is the Monarch app; its one bot user is Monarch, left alone). The bot token, the public key and the application id must all come from the ChallengeBot app.

1. **Developer Portal → New Application**, named ChallengeBot. In it:
   - **Bot**: the bot user; **Reset Token → Copy** gives its token.
   - **General Information**: the **Application ID** and the **Public Key**.
   - **Installation**: turn on **Guild Install** and **User Install**, with the scopes `applications.commands` and `bot`.
2. **Railway** (the app service), with Paul's approval of each, no value printed: `DISCORD_APPLICATION_ID` (ChallengeBot's Application ID), `DISCORD_PUBLIC_KEY` (its public key, hex) and `DISCORD_BOT_TOKEN` (its bot token, read from the clipboard right after a fresh Reset Token → Copy). Without `DISCORD_APPLICATION_ID` the server would register `/challenge` under the sign-in app (`DISCORD_CLIENT_ID`), which is wrong here. Optionally `SITE_URL` (`https://<site>`) for the Play link; without it, the link uses the host Discord called.
3. **Invite ChallengeBot** to the GojiSim server: Installation → Install Link, Guild Install.
4. **Deploy** (push `release`). On start, the server registers `/challenge` under ChallengeBot's app (one idempotent `PUT`), and the log says "/challenge registered with Discord". An unsigned `POST /api/discord/interactions` now answers 401.
5. **ChallengeBot → General Information → Interactions Endpoint URL:** `https://<site>/api/discord/interactions`, then Save. Discord sends a signed check request, and the server answers it.
6. Try it: `/challenge player:@a tester` in the server.

### The players' thread (#605)

On **Accept**, ChallengeBot opens a thread for the two players named "Paul vs Ian". It's private where the bot may make private threads, otherwise a public thread off the challenge message. The bot adds both players and posts the Play link and the match type there; the challenge message keeps its Play button. When the game ends, the bot posts the result (winner and turn count) and archives the thread. A game nobody opens within 30 minutes gets a short note and is archived too. A Decline or an unanswered challenge has no thread; its message closes as before. In a DM (user install) there's no thread, and a missing permission means none either: the Play button is the whole story, and the server logs the refusal's status without any message text. Threads are kept in memory, so after a restart an open thread stays open.

**Permissions** ChallengeBot's role needs in the channels where `/challenge` is used:

- **Create Private Threads** (for a private thread; without it, a public one)
- **Create Public Threads**
- **Send Messages in Threads**
- **Manage Threads** (to archive the thread and add the players)

Set them on ChallengeBot's role in **Server Settings → Roles** (or in the channel's permissions), or in the ChallengeBot app's **Installation → Default Install Settings** before inviting it.

Notes:

- **The 30-minute close:** when the bot can see the channel, the message is edited at 30 minutes. In a DM through a user install it can't, so the next click there says the challenge timed out.
- **Who can play:** a tester needs the Tester role to sign in, as for any online game.
