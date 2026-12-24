<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/sprout/logo-dark.svg">
  <img alt="SproutCode" width="275" src="../assets/sprout/logo-light.svg">
</picture>

I want to leave six agents running, come back an hour later and see the two decisions that still need me.

I'm [Milad](https://github.com/mimen). **SproutCode is my unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code).** I use it every day, from reviewing pull requests to getting a show ready for doors. <!-- features: branding -->

T3 Tools, Inc. has no affiliation with SproutCode and does not maintain, endorse or sponsor it.

[Download for Apple silicon](https://github.com/mimen/sproutcode/releases) · [What changed](UPSTREAM.md) · [How I keep up with T3 Code](UPGRADES.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-inbox-dark.png">
  <img alt="The SproutCode Inbox. Ticketing found 14 repeated ticket codes and recommends keeping guests who share a name but have different tickets." src="readme/sprout-inbox.png">
</picture>

_The screenshots use sample data for Lantern, a fictional show._

## How I work

**Give recurring work a home.** A bot is a thread I keep around for a standing job. Each has a Markdown brief I can change as I learn what makes a good handoff. Here's what I'd give Ticketing.

> Check the guest list against the ticket export before each show. If something looks wrong, bring me the rows in question, explain who it affects and recommend what to do. Wait for my answer before changing the list.

**Put the decision in the Inbox.** In the example above, 14 ticket codes appear twice. Six guests also share names. If I merged the list by name, people with valid tickets would get turned away. I can choose to skip the extra copies, ask to see the rows or open the thread for the full story. I can answer from my phone while the other work continues.

<details>
<summary><strong>See another example</strong> · Finding time for soundcheck</summary>

The stage manager suggests two windows against my calendar. Thursday leaves time to check the monitors before rehearsal. I can adjust the windows and ask for a draft. Picking times doesn't book the room or send a message.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-soundcheck-dark.png">
  <img alt="Soundcheck proposals for Thursday morning and Friday afternoon shown alongside load-in, rehearsal and doors." src="readme/sprout-soundcheck.png">
</picture>

</details>

**Give the work an ending.** Ticketing imported 846 tickets and saved the skipped rows for review. I can type `/settle` to move the thread out of my active list without sending another message to the agent. For a one-off job, I can have it settle itself after a successful run. An open question keeps it around.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-settle-dark.png">
  <img alt="The completed guest list import with the skipped rows in duplicates.csv. The composer offers Settle this thread." src="readme/sprout-settle.png">
</picture>

## How it is maintained

I follow T3 Code's nightly releases. I try to keep each addition in its own files, with a small call from the upstream code that needs it. For example, the server starts [one extra worker](../apps/server/src/orchestration-v2/ForkOneShotSettleReactor.ts) for one-shot threads. That worker owns the rules for when a thread is safe to settle. If upstream moves server startup, I have one call to reconnect.

I merge new releases in order on a separate branch and [run the checks](../scripts/fork/check.sh) before moving `main` forward. [FORK.md](../FORK.md) records why I touched each upstream file. [How updates work](UPGRADES.md) covers a real merge, how builds reach devices and the work still ahead to catch features that quietly disappear in a clean merge.

**For T3 Code maintainers** · I'd start with [`/settle`](UPSTREAM.md#settle-from-the-composer). It calls the existing Settle action. You can cherry-pick it independently of the bots and Inbox. The [feature log](UPSTREAM.md) has the commits, test commands, upstream revisions I tried and the changes I'd keep specific to this fork.

## What else is in the fork

<details>
<summary><strong>Bots and Inbox</strong> · Collaborators, handoffs, drafts and notifications</summary>

### Bots

A bot's brief lives in a folder you choose. Find bots in the sidebar on desktop and web or in the Bots tab on mobile. Open **All bots** beside the sidebar to search by name or browse a group. Each team has its own heading, even when its lead reports to another bot. <!-- features: bots bot-rails bots-tab -->

- Group bots under a parent and open the map to see which bots hand work to each other.
- Open **Bots** in a thread's menu to choose collaborators, or choose **Make this thread a bot…** to give it a standing job. Collaborators share a thread. Each gets one note about new activity on its next run. <!-- features: owner-item collab -->
- An agent can leave a bot a message without waking it. A bot that hits a subscription limit can move to another subscription.

### Today

A bot writes a short briefing around your schedule. See what needs a decision, who's waiting, which projects it affects and what keeps slipping. Open a recommendation to review the original Inbox items together. Today crosses it off when you answer the last one. <!-- features: today -->

### Inbox

Answer in the Inbox or in the conversation on desktop, web and mobile. The agent can keep working on anything independent of your answer. <!-- features: inbox -->

- Switch to **Quick** for short decisions. Snooze an item, revisit it in History or undo an answer.
- Complete tasks and sign-ins, or review and merge a pull request, from the item itself.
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
