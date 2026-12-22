import {
  forkInboxDirectory,
  forkInboxDepartments,
  type ForkInboxType,
} from "@t3tools/client-runtime/state/thread-requests";
import { filterGroup } from "../../ui/NavigationBar.tsx";
import { Platform } from "nitro-ui-core";
import { ChipRow, FilterMenuChip } from "../../ui/MenuChips.tsx";
import { msg } from "gt-i18n";
import { useMessages } from "../../i18n/messages.ts";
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

import { forkInbox, inboxThreadKey as keyOf, useForkGlobalQueue } from "../../state/forkInbox.ts";

const directory = forkInboxDirectory(forkInbox);
type InboxProps = {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly onOpen: (thread: EnvironmentThreadShell) => void;
};
export function ForkWaitingCards(props: InboxProps) {
  const m = useMessages();
  const [type, setType] = useState<ForkInboxType>("all");
  const [department, setDepartment] = useState("all");
  const group = forkInboxDepartments(
    props.threads,
    useAtomValue(directory),
    department,
    m(msg("Chats")),
  );
  const types = filterGroup<ForkInboxType>(
    m(msg("All types")),
    [
      { value: "all", systemImage: "line.3.horizontal.decrease", label: m(msg("All types")) },
      { value: "questions", systemImage: "questionmark.bubble", label: m(msg("Questions")) },
      { value: "tasks", systemImage: "checkmark.square", label: m(msg("Tasks")) },
      { value: "messages", systemImage: "bubble.left", label: m(msg("Messages")) },
      { value: "emails", systemImage: "envelope", label: m(msg("Emails")) },
      { value: "auth", systemImage: "key", label: m(msg("Authentication")) },
    ],
    type,
    setType,
  );
  const departments = filterGroup(
    m(msg("All departments")),
    [{ value: "all", label: m(msg("All departments")) }, ...group.options],
    group.active,
    setDepartment,
  );
  const currentType = types.items.find((item) => item.on);
  const currentDepartment = departments.items.find((item) => item.on);
  // Android's PopupMenu only renders titles, while iOS supplies native system images.
  const glyphs: Record<string, string> = {
    "questionmark.bubble": "❓",
    "checkmark.square": "☑",
    "bubble.left": "💬",
    envelope: "✉",
    key: "🔑",
  };
  const menuItems =
    Platform.OS === "android"
      ? types.items.map((item) => {
          const glyph = item.systemImage && glyphs[item.systemImage];
          return glyph ? { ...item, title: glyph + "  " + item.title } : item;
        })
      : types.items;
  return (
    <>
      <ChipRow inset={20}>
        <FilterMenuChip
          label={currentDepartment?.title ?? m(msg("All departments"))}
          active={group.active !== "all"}
          accessibilityTitle={m(msg("All departments"))}
          items={departments.items}
          onSelect={departments.select}
        />
        <FilterMenuChip
          label={currentType?.title ?? m(msg("All types"))}
          active={type !== "all"}
          selectionIcon={type === "all" ? undefined : currentType?.systemImage}
          accessibilityTitle={m(msg("All types"))}
          items={menuItems}
          onSelect={types.select}
        />
      </ChipRow>
      <FilteredCards
        key={JSON.stringify([type, group.active])}
        threads={group.threads}
        type={type}
        onOpen={props.onOpen}
      />
    </>
  );
}
/** One thread's reported tasks, opened from its composer. */
export function ForkThreadTaskCards({ thread }: { readonly thread: EnvironmentThreadShell }) {
  return <FilteredCards threads={[thread]} type="tasks" onOpen={() => {}} />;
}

function FilteredCards({ threads: filtered, onOpen, type }: InboxProps & { type: ForkInboxType }) {
  const m = useMessages();
  const theme = useTheme();
  const { threads, counts, wakeActions } = useForkGlobalQueue(filtered, type);
  const [position, setPosition] = useState({ id: "", index: 0, last: false });
  const matched = threads.findIndex((t) => keyOf(t) === position.id);
  const index = matched >= 0 ? matched : position.index < threads.length ? position.index : 0;
  const thread = threads[index];
  if (!thread)
    return (
      <Text fontSize={14} color={theme.muted} layout={{ padding: 16 }}>
        {m(msg("No results"))}
      </Text>
    );
  const id = keyOf(thread);
  if (position.id !== id || position.index !== index) setPosition({ id, index, last: false });
  const choose = (next: number, last = false) => {
    const selected = threads[next];
    if (selected) setPosition({ id: keyOf(selected), index: next, last });
  };
  return (
    <View layout={{ flex: 1 }}>
      <WaitingThread
        type={type}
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
  type,
  children,
  thread,
  last,
  onBoundary,
  offset,
  otherCount,
  remoteWake,
}: {
  readonly type: ForkInboxType;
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
    type,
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
