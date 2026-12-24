<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/sprout/logo-dark.svg">
  <img alt="SproutCode" width="320" src="../assets/sprout/logo-light.svg">
</picture>

**SproutCode is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code).** <!-- features: branding -->

I'm [Milad](https://github.com/mimen). I use SproutCode every day to run coding agents. This is my personal build. T3 Tools, Inc. does not maintain, endorse or sponsor it.

I try changes here on real projects and share the ones that might help other people. This fork follows my setup and comes without support. For the original app, see [downloads](https://t3.codes/download) and [the upstream README](../README.md).

[Download SproutCode for Apple silicon](https://github.com/mimen/sprout-code/releases) from the newest release. Choose the arm64 disk image.

**For T3 Code maintainers**

Start with [`/settle`](UPSTREAM.md#settle-from-the-composer). It calls the same action as the Settle button. You can take that commit on its own, without the bots or Inbox below.

[Browse the feature log and patches](UPSTREAM.md) or [see how I bring in nightly updates](UPGRADES.md).

## Bots

A bot is a long-lived thread with a standing job, written as a Markdown file in a folder you choose. <!-- features: bots bot-rails bots-tab -->

- **A place of their own.** Bots get a sidebar section on web and desktop, and a tab in the mobile app. They can be grouped and nested under a parent bot.
- **A map** of every bot and which bots hand work to each other.
- **Collaborators.** Open **Bots** in a thread's menu and check the bots you want to work with. Choose **Make this thread a bot…** to create a bot instead. Their icons appear together on the thread. When several bots share a thread, activity leaves each one a single note to read on its next run. The note won't wake the bot. <!-- features: owner-item collab -->
- **Messages that wait.** An agent can leave a bot a message without waking it.
- **Limits.** When a bot's subscription hits its limit, it can move to another one.

## Inbox

One place to answer everything your agents need from you, on web, desktop and mobile. <!-- features: inbox -->

- **Questions that don't block.** An agent can ask and keep working. Answer from the Inbox or inside the conversation.
- **Replies outside SproutCode.** When a bot links a question to Messages or Slack, replying there prompts it to check what you settled. An unclear reply leaves the question open. Sending still needs your approval.
- **Meeting times.** See suggested times alongside your calendar. A circle marks today. Adjust the times and ask the bot to draft a message. Picking times sends nothing to the other person.
- **Tasks, sign-ins and pull requests** are handled in the item itself, including reviewing and merging a pull request.
- **Updates and reports** from bots, with ratings that teach them what is worth sending.
- **Snooze, history and undo.**
- **Fewer interruptions.** Most question pickers stay off your phone's notifications. On a bot's thread, one left unanswered for an hour stops holding up its other work. <!-- features: urgent-picker-push stale-picker -->

## Message drafts

Agents can draft a message in Comma, a messaging app. You edit, send or discard it from a card in the thread. Only you can send. <!-- features: comma-drafts -->

## Threads

- **Settled threads** appear as individual rows. Unsettle a thread and it returns to its group. <!-- features: flat-settled -->
- **`/settle`** settles the current thread from the composer. Pick it from the slash menu or send it as the whole message. <!-- features: settle-command -->
- **One-shot threads** settle after a successful run. They stay open if pinned, still busy or waiting for an answer. <!-- features: one-shot -->
- **Composer shortcuts.** Use `/q` for open questions and the droplet (`/squeeze`) to find work still worth pursuing. Codex receives `$q` and `$squeeze` automatically. Nitro offers Squeeze thread under +. Install the matching personal skills first. <!-- features: questions-button -->
- **Threads without a project** can start on a machine you choose, and can move into a project later. <!-- features: scratch-machine thread-project-move -->
- **Thread rows** can show the pin as its own item and the status as an icon, and leave out the project when there is none. <!-- features: pin-chip compact-status no-project-label -->
- **Audio attachments** have a seek bar in chat. Playing another preview pauses the first and keeps its place. <!-- features: audio-seek single-audio -->

## Sidebar header

On desktop and web, the SproutCode logo scales with your interface font size and makes room for the artwork when you narrow the sidebar. The pixel forest shows the sun from 6 AM to 6 PM and the moon at night, in your local time. In **Settings → Appearance → Advanced → Sidebar header**, choose **Day** or **Night** to keep one scene, or **Automatic** to switch with the clock. <!-- features: branding -->

## Tools for agents

- **Thread search** also covers archived threads, messages from other agents and the answers you gave to questions. <!-- features: fleet-search -->
- **Delegation** can target another project on the same machine. <!-- features: cross-project-delegate -->
- **Scheduled tasks** can each name their model and an optional gate script that skips runs unless it exits 0. <!-- features: scheduled-task-model scheduled-task-gate-script -->
- **New thread notices** can go to one thread you pick. <!-- features: new-thread-notify -->
- **Sender device.** Agents can tell which of your devices a message came from. <!-- features: device-sender -->
- **`t3 thread send --mode`** chooses how a message is delivered to a busy thread. <!-- features: cli-send-mode -->
- **Safer tools.** A thread tool called with a field it doesn't know is refused, instead of quietly acting on the thread that called it. <!-- features: strict-thread-target -->

If an agent process crashes mid-task, the server can resume it up to three times. A deliberate stop stays stopped. The resumed agent is told which actions may already have happened. <!-- features: crash-resume server -->

## How it is maintained

The [contributor checks](../scripts/fork/rules.ts) protect the fork’s hooks. The [desktop identity](../apps/desktop/src/app/DesktopAppIdentity.ts) keeps the fork separate from upstream. <!-- features: fork-rules identity -->

The fork follows upstream nightly tags. [How updates work](UPGRADES.md) walks through a merge, the release checks and the work underway to catch features lost in a merge. [FORK.md](../FORK.md) records why each upstream file changed.

The [feature log](UPSTREAM.md) links each change to its code and explains what it would take to bring it upstream. The [release history](https://github.com/mimen/sprout-code/releases) tracks what shipped in each build.

## Updating an existing install

If you already use my fork, let the desktop updater install SproutCode when you quit. The name and icon change. Your threads, settings and paired devices stay in the same profile. On iPhone, use the next TestFlight build to get the new app icon.

## License

The source code is [MIT licensed](../LICENSE), like the original. The T3 Code name and logos belong to T3 Tools, Inc. See their [trademark policy](../TRADEMARK.md).

<!--
Internal changes, not features. scripts/fork/readme-check.sh reads this list too.
features: live-turn-guard auto-update env-name upstream-catalogs mobile-channel apple-speech-skip pairing-hash mock-allowlist antigravity-env-strip fork-default-origin test-harness-provider-safety
-->
