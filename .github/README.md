<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/sprout/logo-dark.svg">
  <img alt="SproutCode" width="275" src="../assets/sprout/logo-light.svg">
</picture>

I'm [Milad](https://github.com/mimen). **SproutCode is my unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code).** <!-- features: branding -->

I use agents as much to run my life and my companies as I do to build software and design websites.

I used to think anyone running more than a few specialized agents was LARPing. Today I run **70**. My goal is to have at least one responsible for every area of my life.

Better models let me delegate more, and T3 Code stayed fast with dozens of threads open. I built SproutCode so I can focus on one project while the other agents bring decisions to a single **Inbox**.

T3 Code is one of the best pieces of software I've ever used. I want to become an open source contributor to the project, so I keep changes easy to [review and cherry-pick](UPSTREAM.md).

[Download for Apple silicon](https://github.com/mimen/sproutcode/releases) · [Feature log and patches](UPSTREAM.md) · [How updates work](UPGRADES.md)

_T3 Tools, Inc. has no affiliation with SproutCode and does not maintain, endorse or sponsor it._

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-inbox-dark.png">
  <img alt="The Ticketing bot flags 12 staff passes counted as paid tickets and proposes a correction to the venue report." src="readme/sprout-inbox.png">
</picture>

_The screenshots use sample data for Sundial, a fictional event._

## How it works

Give a long-running agent a standing role and a Markdown brief. In SproutCode, that's a **bot**. Define what it owns, what information it needs and which other bots depend on its work.

The challenge at scale is orchestration. Say a venue moves load-in by two hours. The email bot passes the change to the event bot, which asks Production to check staffing. Only a conflict needs your attention. Review the results regularly and refine the brief or handoff when you find yourself stepping in at the same point.

### What a fleet of bots can do

These examples come from one configured fleet. To build your own, start with recurring work nobody owns and connect the tools each bot needs.

- **Events** · Treat each event as a project. One bot owns the timeline and coordinates changes across production, ticketing and finance.
- **Scheduling** · When a conversation turns into a plan to meet, a scheduling bot checks availability and prepares a personal Cal.com booking link. Share the link to skip the back-and-forth over times.
- **DJ library** · A library bot matches Spotify and SoundCloud saves against your collection and helps you buy missing releases on Beatport and Bandcamp. It automatically imports purchases into rekordbox and organizes them by metadata, leaving more time for listening and curation.
- **AI subscriptions** · A bot tracks usage and reset dates, spots unused capacity and keeps the fleet current as providers release and retire models.
- **Infrastructure** · An infrastructure bot keeps machines connected, traces resource spikes to individual processes and flags early signs of failure.
- **Design and engineering** · A Lead Designer bot turns feedback and saved references into guidance in `design.md` across projects. A Principal Engineer bot maintains engineering instructions, reviews low-risk pull requests and flags changes that need human judgment.
- **Health** · Health bots track appointments, routines and supplements. They help prepare questions about genetic test results for clinical visits.

### Bots are ordinary threads, but built to last.

Read its history, inspect its tool calls, and steer it like any other project thread. Routine messages wait for the next scheduled run, while an urgent message can wake the bot immediately. Work from the Inbox until you want to talk to a bot directly.

When a project thread has context worth keeping, choose **Bots → Make this thread a bot…**. This runs `/make-bot`, a separately installed skill that turns the thread's history into a reusable brief.

### How information moves between bots

**Inflow bots** process messages, email, meeting notes, photos and posts saved across platforms. They send the responsible bot a dated summary and a link to the source.

Sometimes the missing piece is intent. Save a photo of a venue and a bot can ask in the Inbox, **"What caught your eye?"** The lighting might be a reference for Production, the signage an example for the Lead Designer, or the room a lead for a future event. Even a little doomscrolling can turn up something useful.

<details>
<summary>See how Email routes work to Production, Ticketing and Finance</summary>

The map shows the handoffs declared in each bot's brief. Other agents can delegate work directly to the bot responsible for it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-routing-dark.png">
  <img alt="A Bots map showing Email routing a venue confirmation to Production, a revised export to Ticketing and an invoice to Finance." src="readme/sprout-routing.png">
</picture>

</details>

### One request, two ways to answer

SproutCode brings a [Codex-style question picker](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/request_user_input_spec.rs) to any harness with its Model Context Protocol (MCP) tools enabled. The shared tool, [`t3_ask_user`](../apps/server/src/mcp/toolkits/thread/forkInbox.ts), returns a request ID immediately. The answer arrives later as a message, so the agent can continue independent work.

The same request appears in the **thread** and the **Inbox**. Answer wherever you're working. A request can include context, a recommendation and the available actions, so you can decide without reading the full conversation.

<details>
<summary>See the ticket count discrepancy in its original thread</summary>

The venue reported 854 paid tickets. The ticketing export shows 842 paid tickets and 12 staff passes. Review the discrepancy in the original thread or answer the same question in the Inbox.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-thread-dark.png">
  <img alt="The ticketing thread offers to separate staff passes in the draft or flag the discrepancy for the venue." src="readme/sprout-thread.png">
</picture>

</details>

| When an agent needs | You can                                                      |
| ------------------- | ------------------------------------------------------------ |
| A decision          | Pick one or more options, compare previews or write a reply. |
| A meeting time      | Edit your availability and draft a reply for review.         |
| A message reviewed  | Review, edit and send a draft with the Comma integration.    |
| A physical task     | Mark it done, with an optional note.                         |
| Access to a service | Complete the sign-in and let the agent resume.               |
| A code review       | Inspect a pull request and merge it from the item.           |

<details>
<summary>Offer the venue manager times for a walkthrough</summary>

The venue manager asked for a 30-minute walkthrough. The scheduling bot found two openings on your calendar. Adjust either one, then choose **Draft message** to review a reply. This step leaves both times unbooked.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-walkthrough-dark.png">
  <img alt="Two open half hours on the calendar and a Draft message button for replying to the venue manager." src="readme/sprout-walkthrough.png">
</picture>

</details>

<details>
<summary>Mark a maintenance task done</summary>

Home Assistant reports a low battery. Replace it and choose **Mark done**. The bot can then verify that the sensor reconnects.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-sensor-dark.png">
  <img alt="A battery replacement task lists the sensor location and battery type. Notes are optional." src="readme/sprout-sensor.png">
</picture>

</details>

<details>
<summary>Plan the day around open requests with Today</summary>

The ticket counts need review before the 10 AM production call. The timeline shows a three-hour opening between the ticketing walkthrough and the staff briefing, so the file review can wait.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-today-dark.png">
  <img alt="Today links priorities to Inbox requests and shows three appointments on a timeline, with a gap from 12:30 to 3:30 PM." src="readme/sprout-today.png">
</picture>

</details>

### Bring the work into SproutCode

An agent can build a custom view for a task using [T3 Code's inline HTML renderer](../apps/server/src/mcp/toolkits/html/tools.ts). Pair this **generative UI** with a request so you can review the work and make a decision in the same thread.

In this workflow, approving a graphic designer's artwork triggers the next step automatically. The agent resizes the approved file for the website, ticket page and social channels. Compare the crops side by side, then choose whether to save them to the campaign folder.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-campaign-dark.png">
  <img alt="After approval, the agent previews three sizes of the designer's artwork and asks whether to save them to the campaign folder." src="readme/sprout-campaign.png">
</picture>

<details>
<summary>Finish the project thread with /settle</summary>

Once the resized files are in the campaign folder, type `/settle` to close out the thread without sending another message.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-settle-dark.png">
  <img alt="After exporting the artwork, typing /settle offers to settle the thread without sending a message." src="readme/sprout-settle.png">
</picture>

</details>

## Maintaining the fork with upstream in mind

Most SproutCode features live in separate files connected to T3 Code through small hooks. This makes it easier to merge upstream updates into SproutCode and for T3 Code's maintainers to review and cherry-pick individual changes.

For example, [`/settle`](UPSTREAM.md#settle-from-the-composer) calls T3 Code's existing Settle action from the composer. It can be cherry-picked on its own. The [feature log](UPSTREAM.md) lists independent patches, tested upstream revisions and changes that depend on the rest of the fork.

Nightly releases merge in order on a separate branch and pass the [fork checks](../scripts/fork/check.sh) before `main` advances. [FORK.md](../FORK.md) records why each upstream file changed. [How updates work](UPGRADES.md) walks through a real merge and what a clean merge can still miss.

## What else is in the fork

<details>
<summary><strong>Bots and Inbox</strong> · Collaborators, handoffs, drafts and notifications</summary>

### Bots

A bot's brief lives in a folder you choose. Find bots in the sidebar on desktop and web or in the Bots tab on mobile. Open **All bots** beside the sidebar to search by name or browse a group. Each team has its own heading, even when its lead reports to another bot. <!-- features: bots bot-rails bots-tab -->

- Group bots under a parent and open the map to see which bots hand work to each other.
- Open **Bots** in a thread's menu to choose collaborators. Collaborators share a thread. Each gets one note about new activity on its next run. <!-- features: owner-item collab -->
- An agent can leave a bot a message without waking it. A bot that hits a subscription limit can move to another subscription.

### Today

A bot writes a short briefing around your schedule. See what needs a decision, who's waiting, which projects it affects and what is falling behind. Open a recommendation to review the original Inbox items together. Today crosses it off when you answer the last one. <!-- features: today -->

### Inbox

Answer in the Inbox or in the conversation on desktop, web and mobile. The agent can keep working on anything independent of your answer. <!-- features: inbox -->

- Switch to **Quick** for short decisions. Snooze an item (including natural-language times on desktop and web), revisit it in History or undo an answer. <!-- features: natural-snooze -->
- Rate a bot's reports to help it decide what to send next.
- When a bot links a question to Messages or Slack, replying there prompts it to check what you settled. An unclear reply leaves the question open.
- Most questions stay out of phone notifications. On a bot's thread, a question left unanswered for an hour stops holding up its other work. <!-- features: urgent-picker-push stale-picker -->

### Message drafts

With the Comma messaging integration, agents can prepare drafts for review. Edit, send or discard a draft directly in the thread. Only you can send it. <!-- features: comma-drafts -->

</details>

<details>
<summary><strong>Threads and appearance</strong> · Shortcuts, playback, tabs and the pixel forest</summary>

### Threads

- Pick `/settle` from the slash menu or send it as the whole message. Settled threads appear as individual rows. Unsettle one to return it to its group. <!-- features: settle-command flat-settled -->
- A one-shot thread stays open if it's pinned, still busy or waiting for an answer. <!-- features: one-shot -->
- Use `/q` for open questions and the droplet (`/squeeze`) to look for unfinished work. Codex receives `$q` and `$squeeze` automatically. Nitro offers **Squeeze thread** under **+**. These shortcuts require the corresponding skills to be installed separately. <!-- features: questions-button -->
- Start a thread on a machine you choose and move it into a project later. <!-- features: scratch-machine thread-project-move -->
- Thread rows can show a separate pin, display status as an icon and omit the project label when there's no project. <!-- features: pin-chip compact-status no-project-label -->
- Seek through an audio attachment in chat. Playing another preview pauses the first and keeps its place. <!-- features: audio-seek single-audio -->
- Set an ordered fallback list for thread titles and other generated text under **Settings → Threads → Text generation** (defaulting to Gemini Helium → Claude Sonnet 5.6 → GPT-6.2 Sol) so a rate-limited or unavailable provider automatically falls through to the next model. <!-- features: text-generation-fallbacks -->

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

</details>

## Installation and support

For a new install on an Apple silicon Mac, choose the **arm64 disk image** in the [newest release](https://github.com/mimen/sproutcode/releases).

### Updating an existing install

The desktop updater installs SproutCode when you quit. The new name and icon use the same profile, so your threads, settings and paired devices stay in place. If you already use the iPhone build, update through TestFlight for the new icon.

SproutCode is an independent fork without a support channel. For the original app, see [T3 Code downloads](https://t3.codes/download) and the [upstream README](../README.md).

## License

The source code is [MIT licensed](../LICENSE), like the original. The T3 Code name and logos belong to T3 Tools, Inc. See their [trademark policy](../TRADEMARK.md).

<!--
Internal changes, not features. scripts/fork/readme-check.sh reads this list too.
features: live-turn-guard auto-update env-name upstream-catalogs mobile-channel apple-speech-skip pairing-hash mock-allowlist antigravity-env-strip fork-default-origin test-harness-provider-safety
-->
