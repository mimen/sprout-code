# An unofficial fork of T3 Code

This is [@mimen](https://github.com/mimen)'s personal fork of [T3 Code](https://github.com/pingdotgg/t3code), the open source app for running coding agents. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

**You probably want the original.** Get it from [t3.codes](https://t3.codes/download) and read [its README](../README.md). This fork is built for one person's setup, comes with no support, and changes daily.

It follows upstream closely: each night it merges the newest upstream nightly. Everything below is what it adds on top.

## Bots

A bot is a long-lived thread with a standing job, written as a Markdown file in a folder you choose. <!-- features: bots bot-rails bots-tab -->

- **A place of their own.** Bots get a sidebar section on web and desktop, and a tab in the mobile app. They can be grouped and nested under a parent bot.
- **A map** of every bot and which bots hand work to each other.
- **Ownership.** A thread can belong to a bot, and its row shows which one. <!-- features: owner-item -->
- **Messages that wait.** An agent can leave a bot a message without waking it.
- **Limits.** When a bot's subscription hits its limit, it can move to another one.

## Inbox

One place to answer everything your agents need from you, on web, desktop and mobile. <!-- features: inbox -->

- **Questions that don't block.** An agent can ask and keep working. Answer from the Inbox or inside the conversation.
- **Meeting times.** See suggested times alongside your calendar, adjust them, and ask the bot to draft a message. Picking times sends nothing to the other person.
- **Tasks, sign-ins and pull requests** are handled in the item itself, including reviewing and merging a pull request.
- **Updates and reports** from bots, with ratings that teach them what is worth sending.
- **Snooze, history and undo.**
- **Fewer interruptions.** Most question pickers stay off your phone's notifications. On a bot's thread, one left unanswered for an hour stops holding up its other work. <!-- features: urgent-picker-push stale-picker -->

## Message drafts

Agents can draft a message in Comma, a messaging app. You edit, send or discard it from a card in the thread. Only you can send. <!-- features: comma-drafts -->

## Threads

- **Settled threads** appear as individual rows. Unsettle a thread and it returns to its group. <!-- features: flat-settled -->
- **`/settle`** settles the current thread from the composer. <!-- features: settle-command -->
- **One-shot threads** settle themselves when the agent finishes. <!-- features: one-shot -->
- **A `/q` button** in the composer asks the agent to work through your open questions. It needs your own `/q` skill. <!-- features: questions-button -->
- **Threads without a project** can start on a machine you choose, and can move into a project later. <!-- features: scratch-machine thread-project-move -->
- **Thread rows** can show the pin as its own item and the status as an icon, and leave out the project when there is none. <!-- features: pin-chip compact-status no-project-label -->
- **Audio** in a chat can be scrubbed, and only one player plays at a time. <!-- features: audio-seek single-audio -->

## Tools for agents

- **Thread search** also covers archived threads, messages from other agents and the answers you gave to questions. <!-- features: fleet-search -->
- **Delegation** can target another project on the same machine. <!-- features: cross-project-delegate -->
- **Scheduled tasks** can each name their model. <!-- features: scheduled-task-model -->
- **New thread notices** can go to one thread you pick. <!-- features: new-thread-notify -->
- **Sender device.** Agents can tell which of your devices a message came from. <!-- features: device-sender -->
- **`t3 thread send --mode`** chooses how a message is delivered to a busy thread. <!-- features: cli-send-mode -->
- **Safer tools.** A thread tool called with a field it doesn't know is refused, instead of quietly acting on the thread that called it. <!-- features: strict-thread-target -->

## How it is maintained

- [FORK.md](../FORK.md) lists every upstream file the fork touches, and why.
- New code goes in its own files. Upstream files get small hooks marked `fork:`, so upstream merges stay cheap.
- Every push to `main` is checked, built and released. The [release notes](https://github.com/mimen/t3code/releases) list what changed.
- A release fails if a feature in FORK.md is missing from this page.

I try to write fixes and small features so they could go back upstream.

## License

The source code is [MIT licensed](../LICENSE), like the original. The T3 Code name and logos belong to T3 Tools, Inc. See their [trademark policy](../TRADEMARK.md).

<!--
Internal changes, not features. scripts/fork/readme-check.sh reads this list too.
features: live-turn-guard auto-update env-name upstream-catalogs mobile-channel apple-speech-skip pairing-hash mock-allowlist antigravity-env-strip fork-default-origin test-harness-provider-safety
-->
