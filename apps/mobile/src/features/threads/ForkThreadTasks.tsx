import { useAtomValue } from "@effect/atom-react";
import {
  forkBotItemAnswer,
  forkBotItemDismiss,
  forkBotItemKey,
  forkInboxTasks,
} from "@t3tools/client-runtime/state/fork-bots";
import {
  buildPendingUserInputAnswers,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  RuntimeRequestId,
  isForkBotItemSnoozed,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useGT } from "gt-react-native";
import * as Dialog from "../../components/ui/Dialog";
import { forkInbox, useForkReply } from "../../state/fork-inbox";
import { appAtomRegistry } from "../../state/atom-registry";
import { threadEnvironment } from "../../state/threads";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { PendingUserInputCard, type PendingUserInputCardProps } from "./PendingUserInputCard";
import { useThreadListNow } from "./use-thread-list-now";

const { inboxAtom, queue } = forkInbox;
const draftsAtom = Atom.make(new Map<string, PendingUserInputDraftAnswer>()).pipe(Atom.keepAlive);
const busyAtom = Atom.family((_key: string) => Atom.make(false));

const noInbox = Atom.make({
  questions: [],
  drafts: [],
  items: [],
  secretThreads: [],
  pending: false,
});
export function useForkWaiting(enabled = true) {
  const inbox = useAtomValue(enabled ? inboxAtom : noInbox);
  const now = Date.parse(useThreadListNow(inbox.items.map((entry) => entry.item)));
  return {
    ...inbox,
    tasks: forkInboxTasks(inbox, now),
    snoozed: inbox.items.filter((entry) => isForkBotItemSnoozed(entry.item, now)),
  };
}

export type Task = ReturnType<typeof forkInboxTasks>[number];

function taskRequest(
  { item }: Task,
  thread: EnvironmentThreadShell,
  done: string,
): ThreadPendingUserInput {
  return {
    requestId: RuntimeRequestId.make("fork:task:" + item.id),
    createdAt: thread.botReport?.reportedAt ?? thread.updatedAt,
    responseCapability: "message",
    responseMode: "message",
    dismissible: true,
    questions: [
      {
        id: item.id,
        header: item.summary,
        question: item.kind === "do" ? item.summary : item.question,
        ...(item.kind === "decide" ? { forkContext: item.context } : {}),
        options:
          item.kind === "do" ? [{ label: done, description: done, value: "Done" }] : item.options,
        multiSelect: item.multiSelect ?? false,
        allowCustomAnswer: true,
        required: true,
      },
    ],
  };
}

export function useForkThreadTasks(thread: EnvironmentThreadShell | null) {
  const gt = useGT();
  const { tasks, snoozed } = useForkWaiting(!!thread?.botId);
  const canOperate = useEnvironmentScope(
    thread?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const snooze = useAtomCommand(threadEnvironment.snoozeBotItem);
  if (!thread?.botId) return undefined;
  const own = (entry: { environmentId: string; threadId: string }) =>
    entry.environmentId === thread.environmentId && entry.threadId === thread.id;
  const entries = tasks.filter(own);
  const asleep = snoozed.filter(own);
  const requests = entries.map((entry) => taskRequest(entry, thread, gt`Done`));
  const changeSnooze = async (itemId: string, snoozedUntil: string | null) => {
    const result = await snooze({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, itemId, snoozedUntil },
    });
    if (result._tag === "Failure") Dialog.alert(gt`An error occurred.`, gt`Try again.`);
    else appAtomRegistry.refresh(queue({ environmentId: thread.environmentId, input: {} }));
  };
  const wakeActions = canOperate
    ? asleep.map(({ item }) => ({
        id: item.id,
        title: item.summary,
        wake: () => void changeSnooze(item.id, null),
      }))
    : [];
  return { requests, entries, wakeActions, changeSnooze };
}

export function ForkRequestCard(props: PendingUserInputCardProps) {
  const entry = props.inboxBar?.task;
  if (!entry) return <PendingUserInputCard {...props} />;
  return <TaskCard key={forkBotItemKey(entry)} {...props} entry={entry} />;
}

function TaskCard({ entry, ...props }: PendingUserInputCardProps & { readonly entry: Task }) {
  const {
    pendingUserInput: request,
    canOperateThread: canOperate,
    environmentId,
    threadId,
  } = props;
  const key = forkBotItemKey(entry);
  const busy = busyAtom(key);
  const sending = useAtomValue(busy);
  const question = request.questions[0]!;
  const draft = useAtomValue(draftsAtom).get(key);
  const drafts = draft ? { [question.id]: draft } : {};
  const answers = buildPendingUserInputAnswers(request.questions, drafts);
  const setDraft = (value: PendingUserInputDraftAnswer) =>
    appAtomRegistry.update(draftsAtom, (current) => new Map(current).set(key, value));
  const start = useForkReply(environmentId, threadId);
  const reply = async (text: string, resolve = true) => {
    if (!canOperate || appAtomRegistry.get(busy)) return;
    appAtomRegistry.set(busy, true);
    const success = await start(text, resolve ? entry.item : undefined).finally(() =>
      appAtomRegistry.set(busy, false),
    );
    if (!success) return;
    appAtomRegistry.refresh(queue({ environmentId, input: {} }));
    appAtomRegistry.update(draftsAtom, (current) => {
      if (current.get(key) !== draft) return current;
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  };
  return (
    <PendingUserInputCard
      {...props}
      textOnly
      drafts={drafts}
      answers={answers}
      respondingUserInputId={sending ? request.requestId : null}
      onSelectOption={(_, q, value) =>
        setDraft(togglePendingUserInputOptionSelection(q, draft, value))
      }
      onChangeCustomAnswer={(_, __, value) =>
        setDraft(setPendingUserInputCustomAnswer(question, draft, value))
      }
      onSubmit={async () => {
        const answer = answers?.[question.id];
        if (answer !== undefined)
          await reply(
            forkBotItemAnswer(question.id, answer),
            entry.item.kind === "decide" || (!draft?.customAnswer?.trim() && answer === "Done"),
          );
      }}
      onDismiss={() => reply(forkBotItemDismiss(question.id))}
    />
  );
}
