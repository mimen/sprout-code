import type { useForkThreadTasks } from "../features/threads/ForkThreadTasks";
import { useAtomValue } from "@effect/atom-react";
import { isForkCommaDraftSnoozed } from "@t3tools/client-runtime/state/fork-bots";
import {
  forkInboxSelection,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type OrchestrationV2ProjectedTurnItem,
  type RuntimeRequestId,
  type ThreadId,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useState } from "react";
import { useGT } from "gt-react-native";
import { useForkReviewCursor } from "./use-fork-review-cursor";
import * as Dialog from "../components/ui/Dialog";
import { useThreadListNow } from "../features/threads/use-thread-list-now";
import { appAtomRegistry } from "./atom-registry";
import { refreshForkWaiting } from "./fork-inbox";
import { serverEnvironment } from "./server";
import { readEnvironmentScope, useEnvironmentScope } from "./session";
import { environmentThreadDetails, threadEnvironment } from "./threads";
import { useAtomCommand } from "./use-atom-command";

type Thread = { readonly environmentId: EnvironmentId; readonly id: ThreadId };
const updating = Atom.family((_key: string) => Atom.make<RuntimeRequestId | null>(null));
const empty: readonly OrchestrationV2ProjectedTurnItem[] = [];
const noItems = Atom.make(empty);
const unavailable = Atom.make(false);

const openDrafts = (rows: readonly OrchestrationV2ProjectedTurnItem[]) => {
  const open = rows.filter(
    ({ item, visibility, sourceThreadId }) =>
      visibility === "local" &&
      item.type === "comma_draft" &&
      item.draftStatus === "open" &&
      item.threadId === sourceThreadId,
  );
  return open.length ? open : empty;
};

function isCurrent(thread: Thread, request: ThreadPendingUserInput) {
  const question = request.questions[0];
  if (!question?.forkRevision) return true;
  const current = appAtomRegistry
    .get(
      environmentThreadDetails.pendingRequestsAtom({
        environmentId: thread.environmentId,
        threadId: thread.id,
      }),
    )
    ?.userInputs.find((r) => r.requestId === request.requestId)?.questions[0];
  return (
    current?.forkRevision === question.forkRevision &&
    current.forkSnoozedUntil === question.forkSnoozedUntil
  );
}

export function useForkQuestionSelection(
  thread: Thread | null,
  requests: readonly ThreadPendingUserInput[],
  first: boolean,
  tasks?: ReturnType<typeof useForkThreadTasks>,
) {
  const gt = useGT();
  const scope = JSON.stringify([thread?.environmentId, thread?.id]);
  const [waking, setWaking] = useState<{ scope: string; id: RuntimeRequestId } | null>(null);
  const busy = updating(scope);
  const updatingId = useAtomValue(busy);
  const canOperate = useEnvironmentScope(
    thread?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const snooze = useAtomCommand(threadEnvironment.snoozeUserInput);
  const actOnDraft = useAtomCommand(serverEnvironment.actOnCommaDraft, {
    label: "snooze comma draft",
    reportFailure: false,
  });
  const canEditDraft = useAtomValue(
    thread ? serverEnvironment.actOnCommaDraft.permissionAtom(thread.environmentId) : unavailable,
  );
  const drafts = useAtomValue(
    thread && !first && canEditDraft
      ? environmentThreadDetails.timelineVisibleTurnItemsAtom({
          environmentId: thread.environmentId,
          threadId: thread.id,
        })
      : noItems,
    openDrafts,
  );
  const now = useThreadListNow([
    ...requests.map((r) => ({ snoozedUntil: r.questions[0]?.forkSnoozedUntil ?? null })),
    ...drafts.flatMap(({ item }) =>
      item.type === "comma_draft" ? [{ snoozedUntil: item.forkSnoozedUntil ?? null }] : [],
    ),
  ]);
  const nowMs = Date.parse(now);
  const snoozed: ThreadPendingUserInput[] = [];
  const available: ThreadPendingUserInput[] = [];
  for (const pending of requests) {
    const q = pending.questions[0];
    if (q?.forkRevision && q.forkSnoozedUntil && Date.parse(q.forkSnoozedUntil) > nowMs)
      snoozed.push(pending);
    else available.push(pending);
  }
  const snoozedDrafts = drafts.filter(
    ({ item }) => item.type === "comma_draft" && isForkCommaDraftSnoozed(item, nowMs),
  );
  const all = [...available, ...(tasks?.requests ?? [])];
  const cursor = useForkReviewCursor(scope, all, first);
  const { choices, active } = forkInboxSelection(all, cursor.selected);
  // A successful wake can arrive before the updated thread projection. In a thread the question
  // comes back as a card in its conversation, so only the Inbox page turns to it.
  if (waking && (waking.scope !== scope || !snoozed.some((r) => r.requestId === waking.id))) {
    setWaking(null);
    if (first && waking.scope === scope && choices.some((r) => r.requestId === waking.id))
      cursor.select(waking.id);
  }
  const request = active[0] ?? null;
  const task = tasks?.entries[tasks.requests.findIndex((r) => r === request)];
  const change = async (target: ThreadPendingUserInput, until: string | null) => {
    const revision = target.questions[0]?.forkRevision;
    if (
      !thread ||
      !revision ||
      appAtomRegistry.get(busy) ||
      !readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope) ||
      !isCurrent(thread, target)
    )
      return;
    const { environmentId, id: threadId } = thread;
    appAtomRegistry.set(busy, target.requestId);
    const result = await snooze({
      environmentId,
      input: { threadId, requestId: target.requestId, revision, snoozedUntil: until },
    }).finally(() => appAtomRegistry.set(busy, null));
    if (result._tag === "Failure") {
      Dialog.alert(gt`An error occurred.`, gt`Try again.`);
      return;
    }
    refreshForkWaiting(environmentId);
    if (until === null) setWaking({ scope, id: target.requestId });
  };
  return {
    request,
    updatingId,
    canSubmit: () =>
      thread !== null &&
      request !== null &&
      !task &&
      appAtomRegistry.get(busy) !== request.requestId &&
      isCurrent(thread, request),
    inboxBar: {
      ...cursor,
      choices,
      task,
      wakeActions: [
        ...snoozed.map((target) => ({
          id: target.requestId,
          title: target.questions[0]?.question ?? "",
          disabled: !canOperate || updatingId !== null,
          wake: () => void change(target, null),
        })),
        ...snoozedDrafts.flatMap(({ item }) =>
          item.type === "comma_draft" && thread
            ? [
                {
                  id: `draft:${item.id}`,
                  title: item.subject
                    ? `${item.recipientName} · ${item.subject}`
                    : item.recipientName,
                  disabled: !canEditDraft || updatingId !== null,
                  wake: () =>
                    void actOnDraft({
                      environmentId: thread.environmentId,
                      input: {
                        threadId: item.threadId,
                        turnItemId: item.id,
                        expected: { draftId: item.draftId, draftUpdatedAt: item.draftUpdatedAt },
                        action: { type: "snooze", snoozedUntil: null },
                      },
                    }).then((result) => {
                      if (result._tag === "Success") refreshForkWaiting(thread.environmentId);
                      else Dialog.alert(gt`An error occurred.`, gt`Try again.`);
                    }),
                },
              ]
            : [],
        ),
        ...(tasks?.wakeActions ?? []),
      ],
      onLater:
        task && "item" in task && tasks
          ? (until: string) => void tasks.changeSnooze(task.item.id, until)
          : request?.questions[0]?.forkRevision
            ? (until: string) => void change(request, until)
            : undefined,
    },
  };
}
