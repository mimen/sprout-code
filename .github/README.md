<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/sprout/logo-dark.svg">
  <img alt="SproutCode" width="275" src="../assets/sprout/logo-light.svg">
</picture>

I'm [Milad](https://github.com/mimen). **SproutCode is my unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code).** <!-- features: branding -->

I use agents just as much for running my companies and managing my personal life as I do for software engineering and web design. I use them for event production, organizing my music library and files, keeping track of my personal finances and coordinating my teams. They also help me keep up with conversations and remember things I've promised people.

When I'm building a feature, I want to be in the thread, going back and forth with the agent. But if I have dozens of other agents working at the same time, I can't keep up by reading every thread. I built the **Inbox** so each agent can bring me a decision with everything I need to make it, right there.

[Download for Apple silicon](https://github.com/mimen/sproutcode/releases) · [Feature log and patches](UPSTREAM.md) · [How I keep up with T3 Code](UPGRADES.md)

_T3 Tools, Inc. has no affiliation with SproutCode and does not maintain, endorse or sponsor it._

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-inbox-dark.png">
  <img alt="The SproutCode Inbox. Ticketing found 14 repeated ticket codes and recommends keeping guests who share a name but have different tickets." src="readme/sprout-inbox.png">
</picture>

_The screenshots use sample data for Lantern, a fictional show._

## How I work

### A thread can turn into a role

Most projects start in a dedicated thread. Say I'm building a check-in tool for an event. I'm in there with the agent deciding how it should work, trying it out and fixing things. By the time we ship, we've also figured out how to read the ticket export, which mistakes to look for and when to ask me before changing the guest list.

I'm going to need that knowledge at the next event. So I can keep the thread around and give the agent a standing job. That's what I call a **bot**.

In the thread menu, **Bots → Make this thread a bot…** starts `/make-bot`. In my setup, that skill reads back through the thread and turns the parts worth keeping into a Markdown brief. I spell out where the bot fits in my organization, what I can delegate to it, how often it checks in, who it works with and which decisions are mine. That gives a fresh session the context to pick up the job.

### How the bots stay current

I call the bots that keep up with incoming information my **inflow bots**. They tell the bot responsible for a topic what changed, when it happened and where to find the original. That way, Ticketing already has the latest export when another agent or I delegate the next import to it.

- **Messages** picks up changes from conversations. If a venue texts about a new load-in time, Messages passes it on to Production.
- **Email** routes information by subject. A revised ticket export goes to Ticketing. An invoice from the same venue goes to Finance.
- **Meeting Follow-Through** pulls decisions and commitments out of meeting notes. If I promised to send someone a file, it hands that off and checks later that the file actually went out.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-routing-dark.png">
  <img alt="In the Bots map, Email hands a venue confirmation to Production, a revised ticket export to Ticketing and a vendor invoice to Finance." src="readme/sprout-routing.png">
</picture>

_The Bots map shows the handoffs defined in the briefs. These roles, the connected accounts and the `/make-bot` skill are part of my setup. You can define your own._

### A decision I can make from the Inbox

In the guest list example above, Ticketing found 14 repeated ticket codes. Six guests also share names. If we merged by name, we'd turn away people with valid tickets. The agent recommends keeping one entry per code and saving the skipped rows for review.

I want to be able to open an item cold and understand what happened, why it matters and what my options are. I can answer from my phone and the decision goes straight back to the agent that asked. If I need more context, I can ask a follow-up in the Inbox or open the thread and work through it together.

<details>
<summary><strong>See another example</strong> · Finding time for soundcheck</summary>

The stage manager suggests two windows against my calendar. Thursday leaves time to check the monitors before rehearsal. I can adjust the windows and ask for a draft. Picking times doesn't book the room or send a message.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-soundcheck-dark.png">
  <img alt="Soundcheck proposals for Thursday morning and Friday afternoon shown alongside load-in, rehearsal and doors." src="readme/sprout-soundcheck.png">
</picture>

</details>

### When the work is done

Ticketing imported 846 tickets and saved the skipped rows for review. I can `/settle` the import thread and keep Ticketing around for the next event. One-shot threads can settle themselves after a successful run. An open question keeps them around.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-settle-dark.png">
  <img alt="The completed guest list import with the skipped rows in duplicates.csv. The composer offers Settle this thread." src="readme/sprout-settle.png">
</picture>

## How it is maintained

I follow T3 Code's nightly releases. I try to keep each addition in its own files, with a small call from the upstream code that needs it. For example, the server starts [one extra worker](../apps/server/src/orchestration-v2/ForkOneShotSettleReactor.ts) for one-shot threads. That worker owns the rules for when a thread is safe to settle. If upstream moves server startup, I have one call to reconnect.

I merge new releases in order on a separate branch and [run the checks](../scripts/fork/check.sh) before moving `main` forward. [FORK.md](../FORK.md) records why I touched each upstream file. [How updates work](UPGRADES.md) covers a real merge, how builds reach devices and the work still ahead to catch features that quietly disappear in a clean merge.

The [contributor checks](../scripts/fork/rules.ts) protect the fork’s hooks. The [desktop identity](../apps/desktop/src/app/DesktopAppIdentity.ts) keeps the fork separate from upstream. <!-- features: fork-rules identity -->

**For T3 Code maintainers** · I'd start with [`/settle`](UPSTREAM.md#settle-from-the-composer). It calls the existing Settle action. You can cherry-pick it independently of the bots and Inbox. The [feature log](UPSTREAM.md) has the commits, test commands, upstream revisions I tried and the changes I'd keep specific to this fork.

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
