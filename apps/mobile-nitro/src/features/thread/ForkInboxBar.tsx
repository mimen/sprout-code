import {
  RuntimeRequestId,
  type OrchestrationV2ProjectedTurnItem,
  AuthOrchestrationOperateScope,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import {
  forkInboxFilter,
  type ForkInboxType,
  forkInboxLabel,
  resolveQuestionCursor,
  type QuestionCursor,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import { msg } from "gt-i18n";
import {
  forkBackgroundActions,
  isForkCommaDraftSnoozed,
  pickerNamesItem,
} from "@t3tools/client-runtime/state/fork-bots";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { useAtomValue } from "@effect/atom-react";
import { useState, useCallback, useMemo } from "react";
import { Text, View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { refreshInbox, useForkInbox, type useForkGlobalQueue } from "../../state/forkInbox.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { environmentThreadDetails } from "../../state/threads.ts";
import { snoozeTask, taskRequest } from "./ForkTaskBar.tsx";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { serverEnvironment, useEnvironmentScope } from "../../state/server.ts";
import { useThreadListNow } from "../../state/threadList.ts";
import { GlassSurface } from "../../ui/GlassSurface.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { SegmentedControl } from "../../ui/SegmentedControl.tsx";
import { copyText } from "../../ui/uikit.ts";
import { useTheme } from "../../ui/theme.ts";
import { setQuestionSnooze, useSleepingQuestions } from "./ForkQuestionSnooze.tsx";

export function useForkQuestionReview(
  choices: readonly ThreadPendingUserInput[],
  threadRef: ScopedThreadRef,
  thread: EnvironmentThreadShell | null,
  items: readonly OrchestrationV2ProjectedTurnItem[],
  global?: {
    readonly type: ForkInboxType;
    readonly offset: number;
    readonly otherCount: number;
    readonly remoteWake: ReturnType<typeof useForkGlobalQueue>["wakeActions"];
    readonly loading: boolean;
    readonly last: boolean;
    readonly onBoundary?: (direction: number) => void;
  },
) {
  const m = useMessages();
  const { pending, sleeping: delayed } = useForkInbox(!!thread?.botId);
  const show = useMemo(() => forkInboxFilter(global?.type), [global?.type]);
  const listed = (id: string) => choices.some((q) => pickerNamesItem(q, id));
  const tasks = thread?.botId
    ? pending(thread)
        .filter((entry) => !listed(entry.item.id) && show.task(entry.item))
        .map((entry) => ({ entry, thread, request: taskRequest(thread, entry) }))
    : [];
  const snoozedTasks = thread?.botId
    ? delayed
        .filter(
          (row) =>
            row.environmentId === thread.environmentId &&
            row.threadId === thread.id &&
            !listed(row.item.id) &&
            show.task(row.item),
        )
        .map(({ item }) => ({ item, thread }))
    : [];
  const sleeping = useSleepingQuestions(choices);
  const draftNow = Date.parse(
    useThreadListNow(
      items.flatMap(({ item }) =>
        item.type === "comma_draft" && item.draftStatus === "open"
          ? [{ snoozedUntil: item.forkSnoozedUntil ?? null }]
          : [],
      ),
    ),
  );
  const snoozedDrafts = useMemo(
    () =>
      items.flatMap((row) => {
        if (
          row.sourceThreadId !== threadRef.threadId ||
          row.item.threadId !== threadRef.threadId ||
          row.visibility !== "local"
        )
          return [];
        const { item } = row;
        return item.type === "comma_draft" &&
          item.draftStatus === "open" &&
          isForkCommaDraftSnoozed(item, draftNow) &&
          show.draft(item)
          ? [item]
          : [];
      }),
    [items, threadRef.threadId, show, draftNow],
  );
  const extras = useMemo(
    () =>
      items.flatMap((row) => {
        if (
          row.sourceThreadId !== threadRef.threadId ||
          row.item.threadId !== threadRef.threadId ||
          row.visibility !== "local"
        )
          return [];
        const { item } = row;
        const title =
          show.auth &&
          item.type === "secret_request" &&
          item.secretStatus === "pending" &&
          item.status === "waiting"
            ? item.label
            : item.type === "comma_draft" &&
                item.draftStatus === "open" &&
                !isForkCommaDraftSnoozed(item, draftNow) &&
                show.draft(item)
              ? item.recipientName
              : null;
        return title === null
          ? []
          : [{ requestId: RuntimeRequestId.make("item:" + item.id), title, row }];
      }),
    [items, threadRef.threadId, show, draftNow],
  );
  const waits =
    thread && show.tasks
      ? forkBackgroundActions(thread).map((entry) => ({
          requestId: entry.requestId,
          taskId: entry.taskId,
          title: entry.description ?? m(msg("Waiting on a background task")),
          wait: true,
        }))
      : [];
  const awake = [
    ...choices.filter((q) => !sleeping.has(q.requestId) && show.question(q)),
    ...tasks.map((t) => t.request),
    ...waits,
    ...extras,
  ];
  const [cursor, setCursor] = useState<QuestionCursor>({ id: null, index: 0, reviewing: false });
  const [opening, setOpening] = useState<string | null>(null);
  const target = opening ? awake.find((r) => r.requestId === opening) : undefined;
  if (opening && !sleeping.has(opening)) setOpening(null);
  const current = resolveQuestionCursor(
    awake,
    target
      ? { id: target.requestId, index: cursor.index, reviewing: true }
      : global?.last && cursor.id === null && awake.length
        ? { ...cursor, index: awake.length - 1 }
        : cursor,
  );
  if (current !== cursor) setCursor(current);
  const preview = awake[current.index];
  const open = (index: number) => {
    setOpening(null);
    const target = awake[index];
    if (target) setCursor({ id: target.requestId, index, reviewing: true });
  };
  // Timeline rows outlive individual composer renders. Resolve their id against the live thread.
  const openRequest = useCallback(
    (id: string) => {
      const latest = appAtomRegistry
        .get(environmentThreadDetails.pendingRequestsAtom(threadRef))
        ?.userInputs.find((r) => r.requestId === id);
      if (!latest || latest.responseMode !== "message" || latest.questions.length !== 1)
        return false;
      const until = latest.questions[0]?.forkSnoozedUntil;
      if (until && Date.parse(until) > Date.now()) {
        const wake = setQuestionSnooze(threadRef, latest, null);
        if (!wake) return false;
        void wake.then((result) => {
          if (result?._tag !== "Success") setOpening((old) => (old === id ? null : old));
        });
      }
      setOpening(id);
      return true;
    },
    [threadRef],
  );
  const opened = global || current.reviewing ? preview : null;
  const request = opened && "questions" in opened ? opened : null;
  const step = (direction: number) => {
    const next = current.index + direction;
    if (global?.onBoundary && (next < 0 || next >= awake.length))
      return global.onBoundary(direction);
    if (awake.length) open((next + awake.length) % awake.length);
  };
  return {
    awake,
    sleeping: choices.filter((q) => sleeping.has(q.requestId) && show.question(q)),
    snoozedTasks,
    snoozedDrafts,
    task: tasks.find((t) => t.request === request),
    preview,
    index: current.index,
    request,
    opened,
    step,
    cross: !!global?.onBoundary,
    global,
    close: global
      ? undefined
      : () => {
          setOpening(null);
          setCursor({ ...current, reviewing: false });
        },
    open,
    openRequest,
  };
}
export type ForkReview = ReturnType<typeof useForkQuestionReview>;

export function forkInboxCopyId(review: ForkReview) {
  const { opened, task } = review;
  if (!opened) return undefined;
  if ("row" in opened) return opened.row.item.id;
  if ("wait" in opened) return opened.taskId;
  return task?.entry.item.id ?? opened.requestId;
}

const target = { width: 44, height: 44, justifyContent: "center", alignItems: "center" } as const;
function Step({ back, onPress }: { readonly back: boolean; readonly onPress: () => void }) {
  const theme = useTheme();
  const m = useMessages();
  return (
    <View layout={target}>
      <Icon name={back ? "chevron.left" : "chevron.right"} size={15} color={theme.icon} />
      <MenuOverlay
        items={[]}
        accessibilityTitle={back ? m(msg("Previous question")) : m(msg("Next question"))}
        onSelect={() => {}}
        onPress={onPress}
      />
    </View>
  );
}

export function ForkInboxBar({
  threadRef,
  review,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly review: ForkReview;
}) {
  const m = useMessages();
  const theme = useTheme();
  const canOperate = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const canActOnDrafts = useAtomValue(
    serverEnvironment.actOnCommaDraft.permissionAtom(threadRef.environmentId),
  );
  const { awake, sleeping, preview, index, open, close, request, opened, step, cross } = review;
  const count = awake.length;
  const { snoozedTasks, snoozedDrafts } = review;
  if (
    !close &&
    !preview &&
    !cross &&
    !sleeping.length &&
    !snoozedTasks.length &&
    !snoozedDrafts.length &&
    !review.global?.remoteWake.length
  )
    return null;
  const wake = m(msg("Wake now"));
  const copyId = forkInboxCopyId(review);
  const menu = [
    ...(copyId
      ? [
          {
            id: "copy",
            title: m(msg("Copy ID")),
            group: "",
            systemImage: "doc.on.doc",
            on: false,
            disabled: false,
          },
        ]
      : []),
    ...(review.global?.remoteWake ?? []).map(({ id, title, disabled }) => ({
      id,
      title,
      disabled,
      group: wake,
      systemImage: "clock",
      on: false,
    })),
    ...sleeping.map((q) => ({
      id: "wake:" + q.requestId,
      title: forkInboxLabel(q) || q.questions[0]?.question || "",
      on: false,
      group: wake,
      systemImage: "clock",
      disabled: !canOperate,
    })),
    ...snoozedTasks.map((t) => ({
      id: "task:" + t.item.id,
      title: t.item.summary,
      on: false,
      group: wake,
      systemImage: "clock",
      disabled: !canOperate,
    })),
    ...snoozedDrafts.map((d) => ({
      id: "draft:" + d.id,
      title: d.subject ? `${d.recipientName} · ${d.subject}` : d.recipientName,
      on: false,
      group: wake,
      systemImage: "clock",
      disabled: !canActOnDrafts,
    })),
  ];
  const action = (id: string) => {
    if (id === "copy" && copyId) return copyText(copyId);
    const remote = review.global?.remoteWake.find((action) => action.id === id);
    if (remote) return void remote.wake();
    const draft = snoozedDrafts.find((d) => "draft:" + d.id === id);
    if (draft) {
      if (!canActOnDrafts) return;
      void runAtomCommand(
        appAtomRegistry,
        serverEnvironment.actOnCommaDraft,
        {
          environmentId: threadRef.environmentId,
          input: {
            threadId: draft.threadId,
            turnItemId: draft.id,
            expected: { draftId: draft.draftId, draftUpdatedAt: draft.draftUpdatedAt },
            action: { type: "snooze", snoozedUntil: null },
          },
        },
        { reportFailure: false },
      ).then((result) => {
        if (result._tag === "Success") refreshInbox(threadRef.environmentId);
      });
      return;
    }
    if (!canOperate) return;
    if (id.startsWith("wake:")) review.openRequest(id.slice(5));
    const target = snoozedTasks.find((t) => "task:" + t.item.id === id);
    if (target) void snoozeTask(target.thread, target.item.id, null);
  };
  const more = menu.length ? (
    <View layout={target}>
      <Icon name="ellipsis" size={17} color={theme.icon} />
      <MenuOverlay
        key={JSON.stringify([copyId, request?.questions[0]?.forkRevision])}
        accessibilityTitle={m(msg("More actions"))}
        items={menu}
        onSelect={action}
      />
    </View>
  ) : null;
  if (!close && !cross && (!preview || count < 2))
    return (
      more && (
        <GlassSurface cornerRadius={22} layout={{ alignSelf: "flex-end" }}>
          {more}
        </GlassSurface>
      )
    );
  const chat = m(msg("Chat"));
  const inbox = m(msg("Inbox")) + " (" + count + ")";
  return (
    <GlassSurface
      cornerRadius={22}
      layout={{ height: 44, flexDirection: "row", alignItems: "center", paddingHorizontal: 4 }}
    >
      {close &&
        (preview ? (
          <SegmentedControl
            compact
            flex={1}
            options={[
              { value: "chat", label: chat },
              { value: "inbox", label: inbox },
            ]}
            selected={opened ? "inbox" : "chat"}
            onSelect={(mode) => (mode === "chat" ? close() : open(index))}
          />
        ) : (
          <View
            layout={{ flex: 1, flexDirection: "row", alignItems: "center", height: 34, padding: 2 }}
            style={{ background: theme.subtle, cornerRadius: 17 }}
          >
            <View
              layout={{ flex: 1, height: 30, justifyContent: "center" }}
              style={{ background: theme.card, cornerRadius: 15 }}
            >
              <Text
                fontSize={13}
                color={theme.foreground}
                fontWeight="medium"
                textAlign="center"
                numberOfLines={1}
              >
                {chat}
              </Text>
            </View>
            <Text
              fontSize={13}
              color={theme.muted}
              textAlign="center"
              numberOfLines={1}
              layout={{ flex: 1 }}
            >
              {inbox}
            </Text>
          </View>
        ))}
      {(cross || (opened && count > 1)) && (
        <>
          <Step back onPress={() => step(-1)} />
          <View
            layout={{
              flex: close ? undefined : 1,
              minWidth: 40,
              height: 44,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text fontSize={13} color={theme.muted}>
              {String((review.global?.offset ?? 0) + index + 1) +
                " / " +
                ((review.global?.otherCount ?? 0) + Math.max(count, 1))}
            </Text>
            <MenuOverlay
              accessibilityTitle={m(msg("Open request"))}
              items={awake.map((q) => ({
                id: q.requestId,
                title: "title" in q ? q.title : (q.questions[0]?.question ?? ""),
                group: "",
                on: q === preview,
              }))}
              onSelect={(id) => open(awake.findIndex((q) => q.requestId === id))}
            />
          </View>
          <Step back={false} onPress={() => step(1)} />
        </>
      )}
      {more}
    </GlassSurface>
  );
}
