import { useAtomValue } from "@effect/atom-react";
import {
  forkBackgroundActions,
  type ForkBackgroundAction,
  forkBotItemAnswer,
  forkBotTaskAnswer,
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
import {
  forkInboxFilter,
  type ForkInboxType,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  RuntimeRequestId,
  forkBotResolution,
  isForkBotItemSnoozed,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { forkInbox, useForkReply } from "../../state/fork-inbox";
import {
  questionAttachmentDraftKey,
  questionAttachmentPreparationAtom,
} from "../../state/question-attachments";
import {
  clearComposerDraft,
  composerDraftsAtom,
  questionAttachmentDraftsAtom,
} from "../../state/use-composer-drafts";
import { appAtomRegistry } from "../../state/atom-registry";
import { threadEnvironment } from "../../state/threads";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { PendingUserInputCard, type PendingUserInputCardProps } from "./PendingUserInputCard";
import { ForkReviewHeader } from "./ForkInboxBar";
import { useThreadListNow } from "./use-thread-list-now";

const { inboxAtom, queue } = forkInbox;
const draftsAtom = Atom.make(new Map<string, PendingUserInputDraftAnswer>()).pipe(Atom.keepAlive);
const busyAtom = Atom.family((_key: string) => Atom.make(false));

const noInbox = Atom.make({
  questions: [],
  drafts: [],
  items: [],
  secretThreads: [],
  secretItems: [],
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

type BotTask = ReturnType<typeof forkInboxTasks>[number];
export type Task = BotTask | ForkBackgroundAction;

function taskRequest(
  entry: Task,
  thread: EnvironmentThreadShell,
  waiting: string,
): ThreadPendingUserInput {
  if (!("item" in entry)) {
    return {
      requestId: entry.requestId,
      createdAt: entry.createdAt ?? thread.updatedAt,
      responseCapability: "message",
      responseMode: "message",
      dismissible: false,
      questions: [
        {
          id: entry.requestId,
          header: waiting,
          question: entry.description ?? waiting,
          options: [],
          multiSelect: false,
          allowCustomAnswer: false,
          required: false,
        },
      ],
    };
  }
  const { item } = entry;
  return {
    requestId: RuntimeRequestId.make("fork:task:" + forkBotResolution(item).revision),
    createdAt: thread.botReport?.reportedAt ?? thread.updatedAt,
    responseCapability: "message",
    responseMode: "message",
    dismissible: true,
    questions: [
      {
        id: item.id,
        header: item.summary,
        question: item.kind === "do" ? item.summary : item.question,
        ...(item.context ? { forkContext: item.context } : {}),
        options: item.kind === "do" ? [] : item.options,
        multiSelect: item.multiSelect ?? false,
        allowCustomAnswer: true,
        required: true,
      },
    ],
  };
}

export function useForkThreadTasks(thread: EnvironmentThreadShell | null, type?: ForkInboxType) {
  const show = forkInboxFilter(type);
  const gt = useGT();
  const { tasks, snoozed } = useForkWaiting(!!thread?.botId);
  const canOperate = useEnvironmentScope(
    thread?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const snooze = useAtomCommand(threadEnvironment.snoozeBotItem);
  if (!thread) return undefined;
  const waits = show.tasks ? forkBackgroundActions(thread) : [];
  if (!thread.botId && !waits.length) return undefined;
  const own = (entry: { environmentId: string; threadId: string }) =>
    entry.environmentId === thread.environmentId && entry.threadId === thread.id;
  const entries = [...tasks.filter((t) => own(t) && show.task(t.item)), ...waits];
  const asleep = snoozed.filter((t) => own(t) && show.task(t.item));
  const requests = entries.map((entry) =>
    taskRequest(entry, thread, gt`Waiting on a background task`),
  );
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
  if (props.inboxBar?.card) return <ForkReviewHeader bar={props.inboxBar} />;
  const entry = props.inboxBar?.task;
  if (!entry) {
    const request = props.pendingUserInput;
    const question = request.questions[0];
    if (!question?.forkTask || request.questions.length !== 1)
      return <PendingUserInputCard {...props} />;
    return (
      <PendingUserInputCard
        {...props}
        taskActions={
          <TaskActions
            hasReply={
              !!props.drafts[question.id]?.customAnswer?.trim() ||
              !!props.drafts[question.id]?.attachmentCount
            }
            disabled={
              !props.canOperateThread ||
              request.responseCapability === "not_resumable" ||
              props.respondingUserInputId === request.requestId ||
              !!props.drafts[question.id]?.attachmentsBlocked
            }
            sendTask={props.onSubmit}
          />
        }
      />
    );
  }
  if (!("item" in entry)) return props.inboxBar ? <ForkReviewHeader bar={props.inboxBar} /> : null;
  return <TaskCard key={forkBotItemKey(entry)} {...props} entry={entry} />;
}

function TaskCard({ entry, ...props }: PendingUserInputCardProps & { readonly entry: BotTask }) {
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
  const target = questionAttachmentDraftKey(
    environmentId,
    threadId,
    request.requestId,
    question.id,
  );
  const files = useAtomValue(questionAttachmentDraftsAtom(target))[target]?.attachments;
  const preparing = useAtomValue(questionAttachmentPreparationAtom)[target] ?? 0;
  const attachmentsBlocked =
    preparing > 0 ||
    !!files?.some(
      (file) => !file.uploadedAttachmentId || file.uploadEnvironmentId !== environmentId,
    );
  const drafts = {
    [question.id]: { ...draft, attachmentCount: files?.length ?? 0, attachmentsBlocked },
  };
  const answers = buildPendingUserInputAnswers(request.questions, drafts);
  const setDraft = (value: PendingUserInputDraftAnswer) =>
    appAtomRegistry.update(draftsAtom, (current) => new Map(current).set(key, value));
  const start = useForkReply(environmentId, threadId);
  const reply = async (text: string, dismiss = false) => {
    if (
      !canOperate ||
      appAtomRegistry.get(busy) ||
      (appAtomRegistry.get(questionAttachmentPreparationAtom)[target] ?? 0) > 0 ||
      appAtomRegistry.get(composerDraftsAtom)[target]?.attachments !== files ||
      (!dismiss && attachmentsBlocked)
    )
      return;
    const attachments = dismiss
      ? []
      : files?.map((file) => ({
          type: file.type,
          id: file.uploadedAttachmentId!,
          name: file.name,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
        }));
    appAtomRegistry.set(busy, true);
    const success = await start(text, entry.item, attachments).finally(() =>
      appAtomRegistry.set(busy, false),
    );
    if (!success) return;
    if (files && appAtomRegistry.get(composerDraftsAtom)[target]?.attachments === files)
      clearComposerDraft(target);
    appAtomRegistry.refresh(queue({ environmentId, input: {} }));
    appAtomRegistry.update(draftsAtom, (current) => {
      if (current.get(key) !== draft) return current;
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  };
  const text = draft?.customAnswer?.trim() ?? "";
  const sendTask = (done: boolean) => reply(forkBotTaskAnswer(question.id, text, done));
  const disabled = !canOperate || sending || attachmentsBlocked;
  return (
    <PendingUserInputCard
      {...props}
      taskActions={
        entry.item.kind === "do" ? (
          <TaskActions
            hasReply={!!text || !!files?.length}
            disabled={disabled}
            sendTask={sendTask}
          />
        ) : null
      }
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
        if (answer !== undefined) await reply(forkBotItemAnswer(question.id, answer));
      }}
      onDismiss={() => reply(forkBotItemDismiss(question.id), true)}
    />
  );
}

function TaskActions({
  hasReply,
  disabled,
  sendTask,
}: {
  readonly hasReply: boolean;
  readonly disabled: boolean;
  readonly sendTask: (done: boolean) => Promise<unknown>;
}) {
  const gt = useGT();
  return !hasReply ? (
    <Button
      fullWidth
      label={gt`Done`}
      tone="primary"
      disabled={disabled}
      onPress={() => void sendTask(true)}
    />
  ) : (
    <View
      className="flex-row overflow-hidden rounded-full bg-primary"
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Reply`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        className="min-h-12 flex-1 items-center justify-center px-4 active:bg-primary-foreground/15"
        onPress={() => void sendTask(false)}
      >
        <AppText className="text-center font-t3-medium text-base text-primary-foreground">{gt`Reply`}</AppText>
      </Pressable>
      <View className="h-6 w-px self-center bg-primary-foreground/30" />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Reply & mark done`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        className="min-h-12 w-20 flex-row items-center justify-center gap-1 active:bg-primary-foreground/15"
        onPress={() => void sendTask(true)}
      >
        <SymbolView
          name="plus"
          size={13}
          weight="medium"
          tintColorClassName="accent-primary-foreground"
        />
        <SymbolView
          name="checkmark"
          size={17}
          weight="semibold"
          tintColorClassName="accent-primary-foreground"
        />
      </Pressable>
    </View>
  );
}
