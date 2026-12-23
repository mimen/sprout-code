import { useAtomValue } from "@effect/atom-react";
import {
  createForkInboxActions,
  type ForkInboxClient,
  type ForkInboxJob,
  forkInboxJobMachines,
  type ForkInboxNotice,
  replayForkInboxJob,
} from "@t3tools/client-runtime/state/fork-inbox-actions";
import { countInboxByThread } from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  createForkInboxListAtoms,
  forkInboxBotNames,
  forkInboxEntryOfVersion,
  viewForkInbox,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  createForkInboxSession,
  type ForkInboxSavedSubmission,
} from "@t3tools/client-runtime/state/fork-inbox-session";
import {
  type AtomCommand,
  runAtomCommand,
  type AtomCommandOptions,
} from "@t3tools/client-runtime/state/runtime";
import { forkInboxDirectory } from "@t3tools/client-runtime/state/thread-requests";
import { AsyncResult, Atom } from "effect/reactivity";
import { getMessages, mSource } from "gt-react-native";
import { AppState } from "react-native";
import { useThreadListNow } from "../features/threads/use-thread-list-now";
import { writeFileAtomically } from "../lib/atomic-file";
import { scopedThreadKey } from "../lib/scopedEntities";
import { uuidv4 } from "../lib/uuid";
import { appAtomRegistry } from "./atom-registry";
import { forkInbox } from "./fork-inbox";
import { questionReplies } from "./fork-question-replies";
import { environmentSummariesAtom } from "./presentation";
import { serverEnvironment } from "./server";
import { environmentThreadShells, threadEnvironment } from "./threads";
import { clearComposerDraft } from "./use-composer-drafts";

export const inboxAtoms = createForkInboxListAtoms({
  queries: forkInbox,
  machinesAtom: environmentSummariesAtom,
  shellsAtom: environmentThreadShells.threadShellsAtom,
});

/** The last thing the Inbox has to say that is not about an undo, until it was shown. */
export const inboxNoticeAtom = Atom.make<ForkInboxNotice | null>(null).pipe(Atom.keepAlive);

/** Where a message about an entry that is not a question is typed. */
export const inboxMessageDraftKey = (version: string) => `fork-inbox-reply:${version}`;

async function savedFile() {
  const { File, Paths } = await import("expo-file-system");
  return new File(Paths.document, "fork-inbox-submissions.json");
}
async function readSaved(): Promise<readonly ForkInboxSavedSubmission<ForkInboxJob>[]> {
  const file = await savedFile();
  if (!file.exists) return [];
  // This app wrote it. One it cannot read is worth less than starting up.
  try {
    const saved: unknown = JSON.parse(await file.text());
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

const run =
  <W, A, E>(command: AtomCommand<W, A, E>, options: AtomCommandOptions = {}) =>
  (value: W) =>
    runAtomCommand(appAtomRegistry, command, value, { reportFailure: false, ...options });

let messages: ForkInboxClient["messages"] = mSource;
const client: ForkInboxClient = {
  respond: run(threadEnvironment.respondToUserInput),
  dismiss: run(threadEnvironment.dismissUserInput),
  snoozeQuestion: run(threadEnvironment.snoozeUserInput),
  snoozeItem: run(threadEnvironment.snoozeBotItem),
  startTurn: run(threadEnvironment.startTurn),
  actOnInbox: run(threadEnvironment.actOnInbox),
  actOnDraft: run(serverEnvironment.actOnCommaDraft),
  answerSecret: run(serverEnvironment.answerSecretRequest, { reportDefect: false }),
  scheduleTask: run(serverEnvironment.upsertScheduledTask),
  readThread: (ref) => appAtomRegistry.get(environmentThreadShells.threadShellAtom(ref)),
  refresh: (environmentId) => inboxAtoms.refresh(appAtomRegistry, environmentId),
  readItem: (entry) => inboxAtoms.readItem(appAtomRegistry, entry),
  newId: uuidv4,
  get messages() {
    return messages;
  },
  notify: (notice) => appAtomRegistry.set(inboxNoticeAtom, notice),
  onSent: (job, closes) => {
    if (job.type === "answer" && !job.dismisses) {
      const ref = { environmentId: job.environmentId, threadId: job.threadId };
      questionReplies.discard(ref, job.requestId);
      questionReplies.settleSent(ref, job.requestId);
    } else if (job.type === "message")
      for (const id of closes) clearComposerDraft(inboxMessageDraftKey(id));
  },
  creationSource: "mobile",
  holds: true,
};

/**
 * What the user answered and the servers do not have yet. It is written to the device first, so an
 * answer outlives the app and a lost connection, and leaves once.
 */
export const inboxSession = createForkInboxSession<ForkInboxJob>({
  registry: appAtomRegistry,
  holding: {
    save: async (submissions) =>
      writeFileAtomically(await savedFile(), JSON.stringify(submissions)),
    reachable: (job) => {
      const machines = appAtomRegistry.get(environmentSummariesAtom);
      return forkInboxJobMachines(job).every((id) =>
        machines.some(
          ({ environmentId, connectionState }) =>
            environmentId === id && connectionState === "connected",
        ),
      );
    },
    replay: (job, submission) => replayForkInboxJob(client, job, submission),
    stillOpen: (closes) =>
      appAtomRegistry
        .get(inboxAtoms.inboxAtom)
        .entries.some((entry) => closes.includes(forkInboxVersionId(entry))),
  },
});

export const inboxActions = createForkInboxActions(client, inboxSession);

/**
 * Sends what is waiting when the app goes to the background, where its timers stop, and when a
 * machine comes back.
 */
export function installForkInboxDelivery(): () => void {
  void getMessages().then((resolve) => {
    messages = resolve;
  });
  void readSaved()
    .then((saved) => inboxSession.restore(saved))
    .catch(() => undefined);
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "background") inboxSession.flush();
    else if (state === "active") inboxSession.resume();
  });
  const connected = Atom.make((get) =>
    get(environmentSummariesAtom)
      .flatMap(({ environmentId, connectionState }) =>
        connectionState === "connected" ? [environmentId] : [],
      )
      .join(),
  );
  const stop = appAtomRegistry.subscribe(connected, () => inboxSession.resume());
  return () => {
    appState.remove();
    stop();
  };
}

/** Everything bots want from the user on every machine, without what this phone already answered. */
export function useForkInbox() {
  const data = useAtomValue(inboxAtoms.inboxAtom);
  const closed = useAtomValue(inboxSession.stateAtom, (state) => state.closed);
  return viewForkInbox(data, closed, Date.parse(useThreadListNow(data.entries)));
}
export type ForkInbox = ReturnType<typeof useForkInbox>;

const openAtom = Atom.make((get) => {
  const { closed } = get(inboxSession.stateAtom);
  return viewForkInbox(get(inboxAtoms.inboxAtom), closed, Date.now()).open;
});
const countAtom = Atom.map(openAtom, (open) => open.length);
/** What is open now, by bot thread, under the same count as the Inbox. */
export const inboxThreadCountsAtom = Atom.map(openAtom, (open) => {
  const counts = countInboxByThread(
    open.map(({ environmentId, threadId }) => ({ environmentId, threadId })),
    Date.now(),
  );
  return (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
    counts.get(scopedThreadKey(thread.environmentId, thread.id))?.count ?? 0;
});
export const useForkInboxCounts = () => useAtomValue(inboxThreadCountsAtom);
/** An atom, so the tab bar draws again when the number changes and not on every thread update. */
export const useForkInboxCount = () => useAtomValue(countAtom);

const noItemAtom = Atom.make(AsyncResult.initial<never, never>());
/** What an entry shows once opened, or null while it loads. */
export function useForkInboxItem(entry: ForkInboxEntry | ForkInboxHistoryEntry | null) {
  const result = useAtomValue(
    entry === null || entry.type === "wait" ? noItemAtom : inboxAtoms.itemAtom(entry),
  );
  return {
    data: AsyncResult.getOrElse(result, () => null),
    failed: result._tag === "Failure",
  };
}

export const useForkInboxHistory = () => useAtomValue(inboxAtoms.historyAtom);

const botsAtom = forkInboxDirectory(forkInbox);
export function useInboxBots() {
  return forkInboxBotNames(
    useAtomValue(botsAtom),
    useAtomValue(environmentThreadShells.threadShellsAtom),
  );
}
export type InboxBots = ReturnType<typeof useInboxBots>;

/** Takes back the last answer. Resolves the entry it brings back, for the page to open again. */
export function undoInboxAnswer(): string | null {
  if (!inboxSession.undoLatest()) return null;
  const { returned } = appAtomRegistry.get(inboxSession.stateAtom);
  const { entries } = appAtomRegistry.get(inboxAtoms.inboxAtom);
  const entry = forkInboxEntryOfVersion(entries, returned);
  return entry ? forkInboxEntryId(entry) : null;
}
