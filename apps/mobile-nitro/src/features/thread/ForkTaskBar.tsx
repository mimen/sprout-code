import { useAtomValue } from "@effect/atom-react";
import {
  forkBotItemAnswer,
  forkBotItemDismiss,
  forkBotItemKey,
  type forkInboxTasks,
} from "@t3tools/client-runtime/state/fork-bots";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  userInputDraftKey,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope, RuntimeRequestId } from "@t3tools/contracts";
import { msg } from "gt-i18n";
import { useRef, useState } from "react";
import { useMessages, type MessageResolver } from "../../i18n/messages.ts";
import { userInputDraftsAtom } from "../../state/threadRequests.ts";
import { forkInbox, sendInboxMessage } from "../../state/forkInbox.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { useEnvironmentScope } from "../../state/server.ts";
import { environmentThreadDetails, threadEnvironment } from "../../state/threads.ts";
import { PendingUserInputCard, RequestError } from "./RequestCards.tsx";

type Task = ReturnType<typeof forkInboxTasks>[number];

export function taskRequest(
  thread: EnvironmentThreadShell,
  entry: Task,
  m: MessageResolver,
): ThreadPendingUserInput {
  const { item } = entry;
  const done = m(msg("Done"));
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
        options:
          item.kind === "do" ? [{ label: done, description: done, value: "Done" }] : item.options,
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const m = useMessages();
  const { requestId } = request;
  const submit = async (text: string, intent: "answer" | "dismiss") => {
    if (!canOperate || !source || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const key = userInputDraftKey(environmentId, thread.id, requestId);
      const submitted = appAtomRegistry.get(userInputDraftsAtom)[key];
      const draft = submitted?.[item.id];
      // Free text on a task is feedback, even if the user typed the option label.
      const settle =
        intent === "dismiss" ||
        item.kind === "decide" ||
        (!draft?.customAnswer?.trim() && draft?.selectedOptionValues?.includes("Done") === true);
      if (await sendInboxMessage(threadRef, text, settle ? entry : undefined)) {
        const drafts = appAtomRegistry.get(userInputDraftsAtom);
        if (submitted && drafts[key] === submitted) {
          const { [key]: _sent, ...rest } = drafts;
          appAtomRegistry.set(userInputDraftsAtom, rest);
        }
      } else setError(m(msg("Could not send the answer")));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <PendingUserInputCard
      threadRef={threadRef}
      inline
      canOperate={canOperate && !!source}
      onStop={onStop}
      composerShowsStop={false}
      request={request}
      task={{
        busy,
        submit: (answers) => {
          const answer = answers[item.id];
          if (answer !== undefined) void submit(forkBotItemAnswer(item.id, answer), "answer");
        },
        ...(item.kind === "decide"
          ? { snooze: (until: string) => void snoozeTask(thread, item.id, until) }
          : {}),
        dismiss: () => void submit(forkBotItemDismiss(item.id), "dismiss"),
        footer: <RequestError message={error} />,
      }}
    />
  );
}
