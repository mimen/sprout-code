import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useState } from "react";
import { Text, View } from "nitro-ui-renderer";
import { environmentThreadDetails } from "../../state/threads.ts";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { useForkQuestionReview } from "../thread/ForkInboxBar.tsx";
import { ForkInboxReader, ForkRequestIcon } from "../thread/ForkInboxReader.tsx";

import { inboxThreadKey as keyOf, useForkGlobalQueue } from "../../state/forkInbox.ts";

export function ForkWaitingCards({
  threads: filtered,
  onOpen,
}: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly onOpen: (thread: EnvironmentThreadShell) => void;
}) {
  const theme = useTheme();
  const { threads, counts, wakeActions } = useForkGlobalQueue(filtered);
  const [position, setPosition] = useState({ id: "", index: 0, last: false });
  const matched = threads.findIndex((t) => keyOf(t) === position.id);
  const index = matched >= 0 ? matched : position.index < threads.length ? position.index : 0;
  const thread = threads[index];
  if (!thread) return null;
  const id = keyOf(thread);
  if (position.id !== id || position.index !== index) setPosition({ id, index, last: false });
  const choose = (next: number, last = false) => {
    const selected = threads[next];
    if (selected) setPosition({ id: keyOf(selected), index: next, last });
  };
  return (
    <View layout={{ flex: 1 }}>
      <WaitingThread
        key={id}
        offset={threads.slice(0, index).reduce((n, t) => n + (counts.get(keyOf(t)) ?? 1), 0)}
        otherCount={threads.reduce(
          (n, t) => n + (t === thread ? 0 : (counts.get(keyOf(t)) ?? 1)),
          0,
        )}
        remoteWake={wakeActions.filter((action) => action.scope !== id)}
        thread={thread}
        last={matched >= 0 && position.last}
        onBoundary={
          threads.length > 1
            ? (direction) =>
                choose((index + direction + threads.length) % threads.length, direction < 0)
            : undefined
        }
      >
        <View layout={{ flex: 1, flexDirection: "row", height: 44, alignItems: "center", gap: 6 }}>
          <Text
            fontSize={15}
            fontWeight="medium"
            color={theme.foreground}
            numberOfLines={1}
            layout={{ flexShrink: 1 }}
          >
            {thread.title}
          </Text>
          {threads.length > 1 && (
            <>
              <Icon name="chevron.down" size={12} color={theme.iconMuted} />
              <MenuOverlay
                accessibilityTitle={thread.title}
                items={threads.map((t) => ({
                  id: keyOf(t),
                  title: t.title,
                  on: t === thread,
                  group: "",
                }))}
                onSelect={(id) => choose(threads.findIndex((t) => keyOf(t) === id))}
              />
            </>
          )}
        </View>
        <Pressable
          layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
          onPress={() => onOpen(thread)}
        >
          <Icon name="arrow.up.right" color={theme.iconMuted} size={15} />
        </Pressable>
      </WaitingThread>
    </View>
  );
}

// Load only the selected thread's projection, even when the inbox spans remote machines.
function WaitingThread({
  children,
  thread,
  last,
  onBoundary,
  offset,
  otherCount,
  remoteWake,
}: {
  readonly children: React.ReactNode;
  readonly thread: EnvironmentThreadShell;
  readonly last: boolean;
  readonly offset: number;
  readonly otherCount: number;
  readonly remoteWake: ReturnType<typeof useForkGlobalQueue>["wakeActions"];
  readonly onBoundary: ((direction: number) => void) | undefined;
}) {
  const threadRef = { environmentId: thread.environmentId, threadId: thread.id };
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(threadRef));
  const visible = useAtomValue(environmentThreadDetails.timelineVisibleTurnItemsAtom(threadRef));
  const review = useForkQuestionReview(pending?.userInputs ?? [], threadRef, thread, visible, {
    last,
    offset,
    otherCount,
    remoteWake,
    loading: pending === null,
    ...(onBoundary ? { onBoundary } : {}),
  });
  return (
    <>
      <View layout={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 6 }}>
        <ForkRequestIcon review={review} />
        {children}
      </View>
      <ForkInboxReader review={review} threadRef={threadRef} onStop={null} />
    </>
  );
}
