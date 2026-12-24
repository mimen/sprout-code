<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/sprout/logo-dark.svg">
  <img alt="SproutCode" width="275" src="../assets/sprout/logo-light.svg">
</picture>

I'm [Milad](https://github.com/mimen). **SproutCode is my unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code).** <!-- features: branding -->

I use agents as much to run my life and my companies as I do to build software and design websites. SproutCode lets me stay in one project thread while dozens of agents work in the background. When they need a decision, they bring it to one **Inbox**.

[Download for Apple silicon](https://github.com/mimen/sproutcode/releases) · [Feature log and patches](UPSTREAM.md) · [How I keep up with T3 Code](UPGRADES.md)

_T3 Tools, Inc. has no affiliation with SproutCode and does not maintain, endorse or sponsor it._

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-inbox-dark.png">
  <img alt="The DJ library bot proposes a second playlist for three extended mixes. Scheduling, code review, design, home and finance requests share the Inbox." src="readme/sprout-inbox.png">
</picture>

_The screenshots use sample data for Sundial, a fictional event._

## How I work

My setup includes **70 long-running agents**. I call them **bots**. I want at least one bot responsible for each area of my life, so I look for gaps and create a bot when I find recurring work nobody owns.

- **Music** · My DJ library bot reconciles saved tracks and purchases with rekordbox, finds missing files and checks for full-length versions.
- **Content production** · A design bot turns one approved poster into ticketing covers, social ads and website graphics, then checks which placements still need artwork.
- **Scheduling** · Only the scheduling bot can change my calendar. Other bots send it meeting requests so it can find times around existing commitments.
- **Home automation** · The smart home bot checks Home Assistant for unreachable lights, low batteries and stale backups, then traces failures to their source.
- **Personal finance** · A bot compares recurring charges across months to catch duplicate subscriptions and price increases.
- **Team coordination** · Bots track who promised what in meetings and conversations, then check for evidence of delivery before closing a task.

These integrations and briefs are part of my setup. SproutCode provides the threads, scheduling, messaging and Inbox for your own tools and roles.

### Bots are ordinary threads

A bot has a standing role and a Markdown brief. I can read its history, inspect tool calls and steer it like any project thread. Ideally, I only open a bot thread when I want to work with that agent directly.

My **inflow bots** read messages, email and meeting notes. They send the responsible bot a dated summary and a link to the source. A venue confirmation goes to Production, for example, while the invoice goes to Finance. Routine messages wait for the next scheduled run. An urgent message can wake a bot immediately.

<details>
<summary>See how Email routes work to Production, Ticketing and Finance</summary>

The map shows the handoffs declared in each bot's brief. Other agents can delegate work directly to the bot responsible for it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-routing-dark.png">
  <img alt="A Bots map showing Email routing a venue confirmation to Production, a revised export to Ticketing and an invoice to Finance." src="readme/sprout-routing.png">
</picture>

</details>

When a project thread develops expertise I want to keep, **Bots → Make this thread a bot…** starts `/make-bot`. In my setup, this personal skill turns the thread's history into a reusable brief.

### One request, two ways to answer

SproutCode brings a [Codex-style question picker](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/request_user_input_spec.rs) to any harness with its Model Context Protocol (MCP) tools enabled. The shared tool, [`t3_ask_user`](../apps/server/src/mcp/toolkits/thread/forkInbox.ts), returns a request ID immediately. The answer arrives later as a message, so the agent can continue independent work.

I ask agents to include enough context, a recommendation and the available actions so I can decide without reading the thread. The same request appears in the **thread** and the **Inbox**. I can answer in either place.

<details>
<summary>See the same DJ library request in its original thread</summary>

The agent found three extended mixes. Two would shift existing cue points, so it proposes a second playlist to test the transitions safely.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-thread-dark.png">
  <img alt="A request in the DJ library thread offers a second playlist or the original edits, with space for a written reply." src="readme/sprout-thread.png">
</picture>

</details>

| When an agent needs | You can                                                        |
| ------------------- | -------------------------------------------------------------- |
| A decision          | Pick one or more options, compare previews or write a reply.   |
| A meeting time      | Adjust suggested windows on your calendar and request a draft. |
| A message reviewed  | Review, edit and send a draft with the Comma integration.      |
| A physical task     | Follow the steps, record the outcome and hand the work back.   |
| Access to a service | Complete the sign-in and let the agent resume.                 |
| A code review       | Inspect a pull request and merge it from the item.             |

<details>
<summary>Adjust soundcheck times against the week's schedule</summary>

Choosing times prepares a draft. Sending the message and booking the meeting are separate actions.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-soundcheck-dark.png">
  <img alt="Two editable windows alongside existing calendar events and a button to draft a message." src="readme/sprout-soundcheck.png">
</picture>

</details>

<details>
<summary>Report the result of a motion sensor test</summary>

The lights respond, but the sensor stopped reporting motion after a battery change. The bot needs one observation from the room.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-sensor-dark.png">
  <img alt="A Home Assistant diagnostic asks for a motion sensor test and provides an outcome field." src="readme/sprout-sensor.png">
</picture>

</details>

<details>
<summary>Plan the day around open requests with Today</summary>

A daily briefing links priorities to the live Inbox items behind them. Answer the last linked request and Today crosses it off.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-today-dark.png">
  <img alt="Today groups the stage schedule, campaign review and rehearsal alongside the day's appointments." src="readme/sprout-today.png">
</picture>

</details>

### Bring the work into SproutCode

I use **generative UI** to keep the work itself in the conversation. [T3 Code's inline HTML renderer](../apps/server/src/mcp/toolkits/html/tools.ts) lets an agent build a custom view for the task. SproutCode pairs that view with a request for the decision.

Here the agent lays out three crops of the same artwork at their target aspect ratios. I can see where the title and date land, then choose whether to export the set or revise one layout.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-campaign-dark.png">
  <img alt="A custom contact sheet in a thread compares ticket, feed and story artwork. A request below offers to export all three layouts or revise the wide cover." src="readme/sprout-campaign.png">
</picture>

<details>
<summary>Finish the project thread with /settle</summary>

The artwork is ready for review. I can settle the project thread and keep the design bot available for the next campaign.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-settle-dark.png">
  <img alt="After exporting the artwork, typing /settle offers to settle the thread without sending a message." src="readme/sprout-settle.png">
</picture>

</details>

## How it is maintained

I merge T3 Code's nightly releases in order on a separate branch and [run the checks](../scripts/fork/check.sh) before advancing `main`. Most additions live in fork-owned files. For example, one call at server startup connects a [worker](../apps/server/src/orchestration-v2/ForkOneShotSettleReactor.ts) that decides when a one-shot thread can settle.

[FORK.md](../FORK.md) records the reason for each upstream edit. [How updates work](UPGRADES.md) walks through a real merge, release checks and what a clean merge can still miss.

The [contributor checks](../scripts/fork/rules.ts) protect the fork’s hooks. The [desktop identity](../apps/desktop/src/app/DesktopAppIdentity.ts) keeps the fork separate from upstream. <!-- features: fork-rules identity -->

**For T3 Code maintainers** · Start with [`/settle`](UPSTREAM.md#settle-from-the-composer). It calls the existing Settle action and can be cherry-picked independently. The [feature log](UPSTREAM.md) lists isolated patches, test commands and upstream revisions.

## What else is in the fork

<details>
<summary><strong>Bots and Inbox</strong> · Collaborators, handoffs, drafts and notifications</summary>

### Bots

A bot's brief lives in a folder you choose. Find bots in the sidebar on desktop and web or in the Bots tab on mobile. Open **All bots** beside the sidebar to search by name or browse a group. Each team has its own heading, even when its lead reports to another bot. <!-- features: bots bot-rails bots-tab -->

- Group bots under a parent and open the map to see which bots hand work to each other.
- Open **Bots** in a thread's menu to choose collaborators. Collaborators share a thread. Each gets one note about new activity on its next run. <!-- features: owner-item collab -->
- An agent can leave a bot a message without waking it. A bot that hits a subscription limit can move to another subscription.

### Today

A bot writes a short briefing around your schedule. See what needs a decision, who's waiting, which projects it affects and what keeps slipping. Open a recommendation to review the original Inbox items together. Today crosses it off when you answer the last one. <!-- features: today -->

### Inbox

Answer in the Inbox or in the conversation on desktop, web and mobile. The agent can keep working on anything independent of your answer. <!-- features: inbox -->

- Switch to **Quick** for short decisions. Snooze an item, revisit it in History or undo an answer.
- Rate a bot's reports to help it decide what to send next.
- When a bot links a question to Messages or Slack, replying there prompts it to check what you settled. An unclear reply leaves the question open.
- Most questions stay out of phone notifications. On a bot's thread, a question left unanswered for an hour stops holding up its other work. <!-- features: urgent-picker-push stale-picker -->

### Message drafts

My setup uses Comma, a messaging app. Agents can prepare a draft. I edit, send or discard it from the thread. Only I can send it. <!-- features: comma-drafts -->

</details>

<details>
<summary><strong>Threads and appearance</strong> · Shortcuts, playback, tabs and the pixel forest</summary>

### Threads

- Pick `/settle` from the slash menu or send it as the whole message. Settled threads appear as individual rows. Unsettle one to return it to its group. <!-- features: settle-command flat-settled -->
- A one-shot thread stays open if it's pinned, still busy or waiting for an answer. <!-- features: one-shot -->
- Use `/q` for open questions and the droplet (`/squeeze`) to look for unfinished work. Codex receives `$q` and `$squeeze` automatically. Nitro offers **Squeeze thread** under **+**. These shortcuts need my matching personal skills installed. <!-- features: questions-button -->
- Start a thread on a machine you choose and move it into a project later. <!-- features: scratch-machine thread-project-move -->
- Thread rows can show a separate pin, display status as an icon and omit the project label when there's no project. <!-- features: pin-chip compact-status no-project-label -->
- Seek through an audio attachment in chat. Playing another preview pauses the first and keeps its place. <!-- features: audio-seek single-audio -->

### Sidebar header

The pixel forest follows your local clock on desktop and web. The sun comes up at 6 AM and the moon at 6 PM. Choose **Automatic**, **Day** or **Night** in **Settings → Appearance → Advanced → Sidebar header**. The SproutCode name uses the same type size as the project in the breadcrumb. <!-- features: branding -->

An underline marks the active view in groups of tabs, including **Queue** and **History** in the Inbox. <!-- features: flat-tabs -->

</details>

<details>
<summary><strong>Tools for agents</strong> · Search, scheduling and work across projects</summary>

### Tools for agents

- **Thread search** also covers archived threads, messages from other agents and the answers you gave to questions. <!-- features: fleet-search -->
- **Delegation** can target another project on the same machine. <!-- features: cross-project-delegate -->
- **Scheduled tasks** can each name their model and an optional gate script that skips runs unless it exits 0. <!-- features: scheduled-task-model scheduled-task-gate-script -->
- **New thread notices** can go to one thread you pick. <!-- features: new-thread-notify -->
- **Sender device.** Agents can tell which of your devices a message came from. <!-- features: device-sender -->
- **`t3 thread send --mode`** chooses how a message is delivered to a busy thread. <!-- features: cli-send-mode -->
- **Safer tools.** Thread tools reject unknown fields so a typo can't direct work to the wrong thread. <!-- features: strict-thread-target -->

If an agent process crashes mid-task, the server can resume it up to three times. A deliberate stop stays stopped. The resumed agent is told which actions may already have happened. <!-- features: crash-resume server -->

</details>

## Installation and support

For a new install on an Apple silicon Mac, choose the **arm64 disk image** in the [newest release](https://github.com/mimen/sproutcode/releases).

### Updating an existing install

The desktop updater installs SproutCode when you quit. The new name and icon use the same profile, so your threads, settings and paired devices stay in place. If you already use the iPhone build, update through TestFlight for the new icon.

I maintain this for my own use and don't offer support. For the original app, see [T3 Code downloads](https://t3.codes/download) and the [upstream README](../README.md).

## License

The source code is [MIT licensed](../LICENSE), like the original. The T3 Code name and logos belong to T3 Tools, Inc. See their [trademark policy](../TRADEMARK.md).

<!--
Internal changes, not features. scripts/fork/readme-check.sh reads this list too.
features: live-turn-guard auto-update env-name upstream-catalogs mobile-channel apple-speech-skip pairing-hash mock-allowlist antigravity-env-strip fork-default-origin test-harness-provider-safety
-->
