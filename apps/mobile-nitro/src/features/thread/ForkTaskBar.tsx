import { useAtomValue } from "@effect/atom-react";
import { forkBotItemKey, type forkInboxTasks } from "@t3tools/client-runtime/state/fork-bots";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { type ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope, RuntimeRequestId } from "@t3tools/contracts";
import { forkInbox } from "../../state/forkInbox.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { useEnvironmentScope } from "../../state/server.ts";
import { environmentThreadDetails, threadEnvironment } from "../../state/threads.ts";
import { PendingUserInputCard } from "./RequestCards.tsx";

type Task = ReturnType<typeof forkInboxTasks>[number];

export function taskRequest(thread: EnvironmentThreadShell, entry: Task): ThreadPendingUserInput {
  const { item } = entry;
  const requestId = RuntimeRequestId.make("bot-item:" + forkBotItemKey(entry));
  return {
    requestId,
    createdAt: thread.botReport?.reportedAt ?? thread.updatedAt,
    responseCapability: "message",
    dismissible: true,
    questions: [
      {
        id: item.id,
        header: "",
        question: item.kind === "do" ? item.summary : item.question,
        ...(item.context ? { forkContext: item.context } : {}),
        options: item.kind === "do" ? [] : item.options,
        multiSelect: item.multiSelect ?? false,
        allowCustomAnswer: true,
      },
    ],
  };
}

export async function snoozeTask(
  thread: EnvironmentThreadShell,
  itemId: string,
  snoozedUntil: string | null,
) {
  const result = await runAtomCommand(appAtomRegistry, threadEnvironment.snoozeBotItem, {
    environmentId: thread.environmentId,
    input: { threadId: thread.id, itemId, snoozedUntil },
  });
  if (result._tag === "Success")
    appAtomRegistry.refresh(forkInbox.queue({ environmentId: thread.environmentId, input: {} }));
}

export function TaskCard({
  onStop = null,
  thread,
  entry,
  request,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly entry: Task;
  readonly request: ThreadPendingUserInput;
  readonly onStop?: (() => void) | null;
}) {
  const { item, environmentId } = entry;
  const threadRef = { environmentId, threadId: thread.id };
  const source = useAtomValue(environmentThreadDetails.quietThreadAtom(threadRef))?.projection
    .thread;
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  return (
    <PendingUserInputCard
      threadRef={threadRef}
      inline
      canOperate={canOperate && !!source}
      onStop={onStop}
      composerShowsStop={false}
      request={request}
      task={{
        entry,
        snooze: (until: string) => void snoozeTask(thread, item.id, until),
      }}
    />
  );
}
