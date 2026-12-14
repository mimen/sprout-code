import { AuthOrchestrationOperateScope, type ScopedThreadRef } from "@t3tools/contracts";
import {
  forkInboxLabel,
  resolveQuestionCursor,
  type QuestionCursor,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import { msg } from "gt-i18n";
import { pickerNamesItem } from "@t3tools/client-runtime/state/fork-bots";
import { useState, useCallback } from "react";
import { Text, View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { useForkInbox } from "../../state/forkInbox.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { environmentThreadDetails } from "../../state/threads.ts";
import { snoozeTask, taskRequest } from "./ForkTaskBar.tsx";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useEnvironmentScope } from "../../state/server.ts";
import { GlassSurface } from "../../ui/GlassSurface.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { SegmentedControl } from "../../ui/SegmentedControl.tsx";
import { useTheme } from "../../ui/theme.ts";
import { setQuestionSnooze, useSleepingQuestions } from "./ForkQuestionSnooze.tsx";

export function useForkQuestionReview(
  choices: readonly ThreadPendingUserInput[],
  threadRef: ScopedThreadRef,
  thread: EnvironmentThreadShell | null,
  inline = false,
) {
  const m = useMessages();
  const { pending, sleeping: delayed } = useForkInbox(!!thread?.botId);
  const listed = (id: string) => choices.some((q) => pickerNamesItem(q, id));
  const tasks = thread?.botId
    ? pending(thread)
        .filter((entry) => !listed(entry.item.id))
        .map((entry) => ({ entry, thread, request: taskRequest(thread, entry, m) }))
    : [];
  const snoozedTasks = thread?.botId
    ? delayed
        .filter(
          (row) =>
            row.environmentId === thread.environmentId &&
            row.threadId === thread.id &&
            !listed(row.item.id),
        )
        .map(({ item }) => ({ item, thread }))
    : [];
  const sleeping = useSleepingQuestions(choices);
  const awake = [
    ...choices.filter((q) => !sleeping.has(q.requestId)),
    ...tasks.map((t) => t.request),
  ];
  const [cursor, setCursor] = useState<QuestionCursor>({ id: null, index: 0, reviewing: false });
  const [opening, setOpening] = useState<string | null>(null);
  const target = opening ? awake.find((r) => r.requestId === opening) : undefined;
  if (opening && !sleeping.has(opening)) setOpening(null);
  const current = resolveQuestionCursor(
    awake,
    target ? { id: target.requestId, index: cursor.index, reviewing: true } : cursor,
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
  const request = inline || current.reviewing ? preview : null;
  return {
    awake,
    sleeping: choices.filter((q) => sleeping.has(q.requestId)),
    snoozedTasks,
    task: tasks.find((t) => t.request === request),
    preview,
    index: current.index,
    request,
    close: inline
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
  const { awake, sleeping, preview, index, open, close, request } = review;
  const count = awake.length;
  const { snoozedTasks } = review;
  if (!preview && !sleeping.length && !snoozedTasks.length) return null;
  const wake = m(msg("Wake now"));
  const menu = [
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
  ];
  const action = (id: string) => {
    if (!canOperate) return;
    if (id.startsWith("wake:")) review.openRequest(id.slice(5));
    const target = snoozedTasks.find((t) => "task:" + t.item.id === id);
    if (target) void snoozeTask(target.thread, target.item.id, null);
  };
  const more = menu.length ? (
    <View layout={target}>
      <Icon name="ellipsis" size={17} color={theme.icon} />
      <MenuOverlay
        key={JSON.stringify([request?.requestId, request?.questions[0]?.forkRevision])}
        accessibilityTitle={m(msg("More actions"))}
        items={menu}
        onSelect={action}
      />
    </View>
  ) : null;
  if (!preview || (!close && count < 2))
    return (
      more && (
        <GlassSurface cornerRadius={22} layout={{ alignSelf: "flex-end" }}>
          {more}
        </GlassSurface>
      )
    );
  return (
    <GlassSurface
      cornerRadius={22}
      layout={{ height: 44, flexDirection: "row", alignItems: "center", paddingHorizontal: 4 }}
    >
      {close && (
        <SegmentedControl
          compact
          flex={1}
          options={[
            { value: "chat", label: m(msg("Chat")) },
            { value: "inbox", label: m(msg("Inbox")) + (request ? "" : " · " + count) },
          ]}
          selected={request ? "inbox" : "chat"}
          onSelect={(mode) => (mode === "chat" ? close() : open(index))}
        />
      )}
      {request && count > 1 && (
        <>
          <Step back onPress={() => open((index + count - 1) % count)} />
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
              {String(index + 1) + " / " + count}
            </Text>
            <MenuOverlay
              accessibilityTitle={m(msg("Open request"))}
              items={awake.map((q) => ({
                id: q.requestId,
                title: q.questions[0]?.question ?? "",
                group: "",
                on: q === preview,
              }))}
              onSelect={(id) => open(awake.findIndex((q) => q.requestId === id))}
            />
          </View>
          <Step back={false} onPress={() => open((index + 1) % count)} />
        </>
      )}
      {more}
    </GlassSurface>
  );
}
