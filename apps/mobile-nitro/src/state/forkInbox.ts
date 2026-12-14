import { forkInboxFilter, type ForkInboxType } from "@t3tools/client-runtime/state/thread-requests";
import { useAtomValue } from "@effect/atom-react";
import {
  createForkInboxAtoms,
  forkBackgroundActions,
  forkInboxTasks,
} from "@t3tools/client-runtime/state/fork-bots";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  forkBotResolution,
  isForkBotItemSnoozed,
  AuthOrchestrationOperateScope,
  MessageId,
  type ScopedThreadRef,
  type EnvironmentId,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useMemo } from "react";
import { connectionAtomRuntime } from "../connection/runtime.ts";
import { useThreadListNow } from "./threadList.ts";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { randomUUID } from "../platform/native.ts";
import { readEnvironmentScope } from "./server.ts";
import { environmentThreadDetails, threadEnvironment, environmentThreadShells } from "./threads.ts";
import { appAtomRegistry } from "./registry.ts";

export const forkInbox = createForkInboxAtoms(
  connectionAtomRuntime,
  environmentThreadShells.threadShellsAtom,
);
type Task = ReturnType<typeof forkInboxTasks>[number];
type Target = { readonly environmentId: string; readonly threadId: string };
const key = (entry: Target) => JSON.stringify([entry.environmentId, entry.threadId]);

const emptyInbox = Atom.make<Atom.Type<typeof forkInbox.inboxAtom>>({
  items: [],
  questions: [],
  drafts: [],
  secretThreads: [],
  secretItems: [],
  pending: false,
});
export function useForkInbox(enabled = true) {
  const inbox = useAtomValue(enabled ? forkInbox.inboxAtom : emptyInbox);
  const now = useThreadListNow([
    ...inbox.items.map(({ item }) => item),
    ...inbox.questions.map(({ questions }) => ({
      snoozedUntil: questions[0]?.forkSnoozedUntil ?? null,
    })),
  ]);
  return useMemo(() => {
    const nowMs = Date.parse(now);
    const tasks = forkInboxTasks(inbox, nowMs);
    const sleeping = inbox.items.filter(({ item }) => isForkBotItemSnoozed(item, nowMs));
    const external = new Set(
      [...inbox.drafts, ...inbox.secretItems, ...inbox.questions, ...sleeping].map(key),
    );
    const pending = (thread: EnvironmentThreadShell) =>
      tasks.filter(
        (entry) => entry.environmentId === thread.environmentId && entry.threadId === thread.id,
      );
    return { pending, sleeping, external, tasks, inbox, nowMs };
  }, [inbox, now]);
}

export function useForkWaitingThreads(threads: readonly EnvironmentThreadShell[]) {
  const { pending, external } = useForkInbox();
  return useMemo(
    () =>
      threads.filter(
        (thread) =>
          thread.archivedAt === null &&
          (thread.hasPendingUserInput ||
            forkBackgroundActions(thread).length > 0 ||
            external.has(key({ environmentId: thread.environmentId, threadId: thread.id })) ||
            (thread.botId && pending(thread).length > 0)),
      ),
    [threads, pending, external],
  );
}

export function refreshInbox(environmentId: EnvironmentId) {
  appAtomRegistry.refresh(forkInbox.questions({ environmentId, input: {} }));
}

export async function sendInboxMessage(ref: ScopedThreadRef, text: string, entry?: Task) {
  if (entry && (entry.environmentId !== ref.environmentId || entry.threadId !== ref.threadId))
    return false;
  const source = appAtomRegistry.get(environmentThreadDetails.quietThreadAtom(ref))?.projection
    .thread;
  if (!source || !readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope))
    return false;
  const result = await runAtomCommand(appAtomRegistry, threadEnvironment.startTurn, {
    environmentId: ref.environmentId,
    input: {
      threadId: ref.threadId,
      ...(entry ? { forkBotResolutions: [forkBotResolution(entry.item)] } : {}),
      message: { messageId: MessageId.make(randomUUID()), role: "user", text, attachments: [] },
      runtimeMode: source.runtimeMode,
      interactionMode: source.interactionMode,
      dispatchMode: "auto",
    },
  });
  if (result._tag !== "Success") return false;
  if (entry)
    appAtomRegistry.refresh(forkInbox.queue({ environmentId: ref.environmentId, input: {} }));
  return true;
}

export const inboxThreadKey = (thread: EnvironmentThreadShell) =>
  key({ environmentId: thread.environmentId, threadId: thread.id });

// Keep remote thread details lazy. The scoped index covers the other threads' counts and wake actions.
export function useForkGlobalQueue(
  filtered: readonly EnvironmentThreadShell[],
  type: ForkInboxType,
) {
  const show = forkInboxFilter(type);
  const { tasks, sleeping, inbox, nowMs } = useForkInbox();
  const scopes = new Map(filtered.map((thread) => [inboxThreadKey(thread), thread]));
  const counts = new Map<string, number>();
  const snoozed = new Set<string>();
  const wakeActions = [];
  for (const entry of [
    ...tasks.filter((entry) => show.task(entry.item)),
    ...inbox.drafts.filter(show.draft),
    ...(show.auth ? inbox.secretItems : []),
    ...(show.tasks ? filtered.flatMap(forkBackgroundActions) : []),
  ]) {
    const scope = key(entry);
    counts.set(scope, (counts.get(scope) ?? 0) + 1);
  }
  for (const entry of [
    ...inbox.questions.filter(show.question),
    ...sleeping.filter((e) => show.task(e.item)),
  ]) {
    const scope = key(entry);
    const thread = scopes.get(scope);
    if (!thread) continue;
    const q = "questions" in entry ? entry.questions[0] : null;
    const item = "item" in entry ? entry.item : null;
    const until = q?.forkSnoozedUntil;
    if (!item && !(until && Date.parse(until) > nowMs)) {
      counts.set(scope, (counts.get(scope) ?? 0) + 1);
      continue;
    }
    snoozed.add(scope);
    const { environmentId, id: threadId } = thread;
    const requestId = "requestId" in entry ? entry.requestId : null;
    const revision = q?.forkRevision;
    const wake = async () => {
      if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
      const result = item
        ? await runAtomCommand(appAtomRegistry, threadEnvironment.snoozeBotItem, {
            environmentId,
            input: { threadId, itemId: item.id, snoozedUntil: null },
          })
        : requestId && revision !== undefined
          ? await runAtomCommand(appAtomRegistry, threadEnvironment.snoozeUserInput, {
              environmentId,
              input: { threadId, requestId, revision, snoozedUntil: null },
            })
          : null;
      if (result?._tag === "Success") {
        if (item) appAtomRegistry.refresh(forkInbox.queue({ environmentId, input: {} }));
        else refreshInbox(environmentId);
      }
    };
    wakeActions.push({
      scope,
      id: JSON.stringify([scope, requestId, item?.id]),
      title: q?.question ?? item?.summary ?? "",
      disabled: !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope),
      wake,
    });
  }
  const active = filtered.filter(
    (t) => counts.has(inboxThreadKey(t)) || (type === "all" && !snoozed.has(inboxThreadKey(t))),
  );
  const fallback = active.length
    ? active
    : filtered.filter((t) => snoozed.has(inboxThreadKey(t))).slice(0, 1);
  return { threads: fallback, counts, wakeActions, show };
}
