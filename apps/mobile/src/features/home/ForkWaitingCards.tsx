import { useGT } from "gt-react-native";
import { AppText } from "../../components/ui/AppText";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { useState } from "react";
import { Keyboard, ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { ForkRequestReader } from "../threads/ForkRequestReader";
import { RequestIcon, forkInboxIcon } from "../threads/ForkInboxTitle";
import { forkInboxCopyId, ForkSnoozedMenu } from "../threads/ForkQuestionLater";
import { useThreadListNow } from "../threads/use-thread-list-now";
import { useSharedValue, useDerivedValue } from "react-native-reanimated";
import { Chip } from "../../components/ui/Chip";
import { useEnvironmentScope } from "../../state/session";
import { environmentThreadDetails } from "../../state/threads";
import { useThreadRequestsForInbox } from "../../state/use-selected-thread-requests";
import { ForkQuestionPager } from "../threads/ForkInboxBar";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { SecretRequestCard } from "../threads/SecretRequestCard";
import { CommaDraftCard } from "../threads/CommaDraftCard";
import { useForkThreadTasks, ForkRequestCard, useForkWaiting } from "../threads/ForkThreadTasks";
import { QuestionText } from "../threads/PendingUserInputCard";

import { keyOf, useForkGlobalQueue } from "./use-fork-global-queue";

export function useForkWaitingThreads(threads: readonly EnvironmentThreadShell[]) {
  const { tasks, snoozed, secretThreads, drafts, questions } = useForkWaiting();
  const waiting = new Set(
    [
      ...secretThreads,
      ...tasks,
      ...snoozed,
      ...drafts,
      ...questions.filter((q) => q.questions[0]?.forkSnoozedUntil),
    ].map((ref) => JSON.stringify([ref.environmentId, ref.threadId])),
  );
  return threads.filter(
    (t) => t.archivedAt === null && (t.hasPendingUserInput || waiting.has(keyOf(t))),
  );
}

export function ForkWaitingCards({
  threads: filtered,
  openThread,
}: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly openThread: (thread: EnvironmentThreadShell) => void;
}) {
  const queue = useForkGlobalQueue(filtered);
  const { threads } = queue;
  const [cursor, setCursor] = useState({ key: "", index: 0, reverse: false });
  const found = threads.findIndex((t) => keyOf(t) === cursor.key);
  const index = found < 0 ? cursor.index % threads.length : found;
  const thread = threads[index];
  if (!thread) return null;
  if (found !== cursor.index || found === -1)
    setCursor({ key: keyOf(thread), index, reverse: found !== -1 && cursor.reverse });
  return (
    <KeyboardAvoidingView automaticOffset behavior="height" className="flex-1">
      <WaitingThread
        key={keyOf(thread)}
        thread={thread}
        reverse={found !== -1 && cursor.reverse}
        onOpen={() => openThread(thread)}
        threadIndex={index}
        queue={queue}
        moveThread={(step) => {
          const target = (index + step + threads.length) % threads.length;
          setCursor({ key: keyOf(threads[target]!), index: target, reverse: step < 0 });
        }}
      />
    </KeyboardAvoidingView>
  );
}

function WaitingThread({
  thread,
  reverse,
  onOpen,
  threadIndex,
  queue,
  moveThread,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly reverse: boolean;
  readonly onOpen: () => void;
  readonly threadIndex: number;
  readonly queue: ReturnType<typeof useForkGlobalQueue>;
  readonly moveThread: (step: number) => void;
}) {
  const { environmentId, id: threadId } = thread;
  const pending = useAtomValue(
    environmentThreadDetails.pendingRequestsAtom({ environmentId, threadId }),
  );
  const items = useAtomValue(
    environmentThreadDetails.visibleTurnItemsAtom({ environmentId, threadId }),
  );
  const tasks = useForkThreadTasks(thread);
  const gt = useGT();
  const { threads, drafts, counts } = queue;
  const iconColor = useControlTheme().colors["--color-icon-subtle"];
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const progress = useSharedValue(1);
  const coverage = useSharedValue(0);
  const availableHeight = useSharedValue(640);
  const maxHeight = useDerivedValue(() =>
    Math.min(availableHeight.value, Math.max(224, Math.min(360, availableHeight.value * 0.5))),
  );
  const inputs = pending?.userInputs ?? [];
  const now = Date.parse(
    useThreadListNow(
      inputs.map((r) => ({ snoozedUntil: r.questions[0]?.forkSnoozedUntil ?? null })),
    ),
  );
  const asleep = inputs.filter((r) => {
    const until = r.questions[0]?.forkSnoozedUntil;
    return until && Date.parse(until) > now;
  });
  const extras = items.filter(
    ({ item, visibility, sourceThreadId }) =>
      visibility === "local" &&
      sourceThreadId === threadId &&
      item.threadId === threadId &&
      ((item.type === "secret_request" &&
        item.status === "waiting" &&
        item.secretStatus === "pending") ||
        (item.type === "comma_draft" && item.draftStatus === "open")),
  );
  const keys = [
    ...inputs.filter((r) => !asleep.includes(r)).map((r) => "request:" + r.requestId),
    ...(tasks?.requests.map((t) => "task:" + t.requestId) ?? []),
    ...extras.map((e) => "extra:" + e.item.id),
  ];
  const [position, setPosition] = useState<{ key: string; index: number } | null>(null);
  const found = keys.findIndex((k) => k === position?.key);
  const index =
    found !== -1
      ? found
      : !position && reverse
        ? Math.max(0, keys.length - 1)
        : (position?.index ?? 0) % Math.max(keys.length, 1);
  const key = keys[index];
  if (key && pending && (position?.key !== key || position.index !== index))
    setPosition({ key, index });
  const taskIndex = tasks?.requests.findIndex((t) => "task:" + t.requestId === key) ?? -1;
  const state = useThreadRequestsForInbox(
    thread,
    pending && {
      ...pending,
      userInputs: inputs.filter((r) => asleep.includes(r) || "request:" + r.requestId === key),
    },
    true,
    tasks && {
      ...tasks,
      requests: taskIndex >= 0 ? [tasks.requests[taskIndex]!] : [],
      entries: taskIndex >= 0 ? [tasks.entries[taskIndex]!] : [],
    },
  );
  const { activePendingUserInput: request, inboxBar } = state;
  const extra = extras.find((e) => "extra:" + e.item.id === key);
  const context = drafts
    .find(
      (d) =>
        d.threadId === threadId &&
        d.environmentId === environmentId &&
        d.turnItemId === extra?.item.id,
    )
    ?.context.join("\n\n");
  const move = (step: number) => {
    Keyboard.dismiss();
    const next = index + step;
    if (threads.length > 1 && (next < 0 || next >= keys.length)) {
      moveThread(step);
      return;
    }
    if (!keys.length) return;
    const target = (next + keys.length) % keys.length;
    setPosition({ key: keys[target]!, index: target });
  };
  const wakeActions = [
    ...inboxBar.wakeActions,
    ...queue.wakeActions.filter((action) => action.scope !== keyOf(thread)),
  ];
  const sizes = threads.map((t, i) =>
    i === threadIndex ? Math.max(keys.length, 1) : (counts.get(keyOf(t)) ?? 1),
  );
  const total = sizes.reduce((n, size) => n + size, 0);
  const offset = sizes.slice(0, threadIndex).reduce((n, size) => n + size, 0);
  return (
    <>
      <View className="flex-row items-center gap-1 px-4 pb-1">
        {(extra || request) && <RequestIcon icon={forkInboxIcon({ ...inboxBar, card: extra })} />}
        <View className="min-w-0 flex-1 items-start">
          <Chip label={thread.title} trailingIcon="chevron.right" onPress={onOpen} />
        </View>
        <ForkSnoozedMenu
          wakeActions={wakeActions}
          copyId={extra?.item.id ?? forkInboxCopyId(inboxBar) ?? request?.requestId}
        />
      </View>
      <View
        className="min-h-0 flex-1"
        onLayout={(event) => availableHeight.set(event.nativeEvent.layout.height)}
      >
        {!extra && !request && (
          <AppText className="px-5 py-4 text-foreground-muted" textRole="footnote">
            {wakeActions.length
              ? gt({ context: "thread list section" })`Snoozed`
              : pending
                ? gt`No questions of this kind wait on you.`
                : gt`Loading…`}
          </AppText>
        )}
        {extra ? (
          <ScrollView
            key={key}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerClassName={
              extra.item.type === "secret_request"
                ? "grow justify-end px-4 py-2"
                : "gap-3 px-4 py-2"
            }
          >
            {extra.item.type === "secret_request" ? (
              <SecretRequestCard
                threadId={threadId}
                projectedItem={extra}
                environmentId={environmentId}
                iconColor={iconColor}
              />
            ) : (
              <>
                {context && (
                  <QuestionText
                    markdown={context}
                    environmentId={environmentId}
                    threadId={threadId}
                    workspaceRoot={thread.worktreePath}
                    setDirection={undefined}
                    preserveSoftBreaks
                  />
                )}
                <CommaDraftCard
                  threadId={threadId}
                  environmentId={environmentId}
                  projectedItem={extra}
                />
              </>
            )}
          </ScrollView>
        ) : (
          request && (
            <>
              {inboxBar.choices.length ? (
                <ForkRequestReader
                  responding={inboxBar.responding}
                  environmentId={environmentId}
                  threadId={threadId}
                  workspaceRoot={thread.worktreePath}
                  pendingUserInput={request}
                />
              ) : (
                <View className="flex-1" />
              )}
              <View className="px-3">
                <ForkRequestCard
                  inline
                  inboxBar={{ ...inboxBar, wakeActions: [] }}
                  key={request.requestId}
                  environmentId={environmentId}
                  threadId={threadId}
                  workspaceRoot={thread.worktreePath}
                  canOperateThread={canOperate}
                  pendingUserInput={request}
                  maxHeight={maxHeight}
                  collapsed={false}
                  onToggleCollapsed={() => {}}
                  cardProgress={progress}
                  cardCoverage={coverage}
                  drafts={state.activePendingUserInputDrafts}
                  answers={state.activePendingUserInputAnswers}
                  respondingUserInputId={state.respondingUserInputId}
                  onSelectOption={state.onSelectUserInputOption}
                  onChangeCustomAnswer={state.onChangeUserInputCustomAnswer}
                  onSubmit={state.onSubmitUserInput}
                  onDismiss={state.onDismissUserInput}
                />
              </View>
            </>
          )
        )}
      </View>
      {total > 1 && (
        <View className="items-center py-1">
          <ForkQuestionPager count={total} index={offset + index} move={move} />
        </View>
      )}
    </>
  );
}
