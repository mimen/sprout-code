import { ForkInboxCount } from "./ForkInboxCount";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import {
  botReplied,
  forkBotLimitLine,
  regularBots,
} from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { canSnooze, type SnoozePreset } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { activeForkBotLimit, type EnvironmentId } from "@t3tools/contracts";
import { part, plural, useGT, useMessages } from "gt-react-native";
import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { Menu } from "../../components/ui/Menu";
import { cn } from "../../lib/cn";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import { useForkBotRanking, useForkBotsLookup } from "../../state/forkBots";
import { useWorkspaceTabsSelector } from "../layout/workspace/WorkspaceTabsContext";
import { ForkBotIcon } from "../threads/forkBotIcon";
import { useThreadRowLayout } from "../threads/thread-row-layout";
import { ThreadRowStatus, threadRowStatusLabel } from "../threads/thread-list-items";
import type { BulkThreadListHandlers } from "../threads/ThreadListSelectionBar";
import {
  buildThreadListRowItems,
  threadHasUnseenCompletion,
  type ThreadListRowItem,
} from "../threads/threadList";
import {
  type ForkBotsTabEntry,
  forkBotsTabTreeThreads,
  forkBotsTabWaiting,
  resolveForkBotsTab,
} from "./forkBotsTabTree";

type Shell = EnvironmentThreadShell;
type BotEntry = Extract<ForkBotsTabEntry<Shell>, { kind: "bot" }>;
type QuietEntry = Extract<ForkBotsTabEntry<Shell>, { kind: "quiet" }>;

export type ForkBotsTabItem =
  | { readonly type: "list-fork-bot"; readonly key: string; readonly entry: BotEntry }
  | { readonly type: "list-fork-bots-quiet"; readonly key: string; readonly entry: QuietEntry };

export function isForkBotsTabItem(item: { readonly type: string }): item is ForkBotsTabItem {
  return item.type === "list-fork-bot" || item.type === "list-fork-bots-quiet";
}

export function forkBotsTabItemsEqual(
  previous: { readonly type: string },
  item: { readonly type: string },
): boolean {
  if (!isForkBotsTabItem(previous) || !isForkBotsTabItem(item)) return false;
  if (previous.key !== item.key) return false;
  const { entry } = item;
  const before = previous.entry;
  if (entry.kind === "quiet" || before.kind === "quiet")
    return (
      entry.kind === "quiet" &&
      before.kind === "quiet" &&
      entry.revealed === before.revealed &&
      entry.divider === before.divider &&
      entry.bots.length === before.bots.length &&
      entry.bots.every((bot, index) => bot === before.bots[index])
    );
  return (
    entry.thread === before.thread &&
    entry.state === before.state &&
    entry.depth === before.depth &&
    entry.expanded === before.expanded &&
    entry.expandable === before.expandable &&
    entry.hiddenOwned === before.hiddenOwned &&
    entry.owned.length === before.owned.length &&
    entry.owned.every((thread, index) => thread === before.owned[index]) &&
    entry.inboxCount === before.inboxCount &&
    entry.due === before.due &&
    entry.away === before.away &&
    entry.divider === before.divider
  );
}

// ponytail: session-only like the Later shelf; bots start collapsed on each launch.
let tabState = {
  open: new Set<string>() as ReadonlySet<string>,
  revealed: new Set<string>() as ReadonlySet<string>,
  showAll: false,
};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const update = (next: Partial<typeof tabState>) => {
  tabState = { ...tabState, ...next };
  for (const listener of listeners) listener();
};
const toggled = (keys: ReadonlySet<string>, key: string) => {
  const next = new Set(keys);
  if (!next.delete(key)) next.add(key);
  return next;
};
const toggleOpen = (key: string) => update({ open: toggled(tabState.open, key) });
const toggleRevealed = (key: string) => update({ revealed: toggled(tabState.revealed, key) });

const DEPTH_SUFFIX = ":depth:";
const keyOf = (thread: Pick<Shell, "environmentId" | "id">) =>
  `${thread.environmentId}:${thread.id}`;

/**
 * fork: bots-tab. The Bots tab's tree, the user's usual bots above it, and the frame that indents owned rows
 * and leads search results with their bot's icon. Inert on every other tab.
 */
export function useForkBotsTab(input: {
  readonly inboxCount: (thread: Shell) => number;
  readonly threads: ReadonlyArray<Shell>;
  readonly environmentId: EnvironmentId | null;
  readonly searching: boolean;
  readonly now: string;
  readonly queuedThreadKeys: ReadonlySet<string>;
  readonly resolvedSnoozePresets: ReadonlyMap<EnvironmentId, ReadonlyArray<SnoozePreset>>;
  readonly pane: "screen" | "sidebar";
  readonly onSelectThread: (thread: Shell) => void;
  readonly onPinThread: (thread: Shell) => Promise<boolean>;
  readonly onUnpinThread: (thread: Shell) => Promise<boolean>;
  readonly bulkActions: BulkThreadListHandlers;
}) {
  const active = useWorkspaceTabsSelector((state) => state.selectedTab === "bots") === true;
  const state = useSyncExternalStore(subscribe, () => tabState);
  const lookup = useForkBotsLookup(input.threads);
  const messages = useMessages();
  const rowLayout = useThreadRowLayout();
  // A bot's status line shows only while Thread rows puts something under the title.
  const showStatus = [...rowLayout.middle, ...rowLayout.bottom].some(
    (token) => token.id !== "spacer",
  );
  const ranked = useForkBotRanking(input.threads, active);
  const nowMs = Date.parse(input.now);
  // The compiler leaves these unmemoized, and Home re-renders while scrolling; without this every
  // scroll frame rebuilds the tree and the dock's chips.
  const threads = useMemo(
    () => (active ? forkBotsTabTreeThreads(input.threads, input.now, input.environmentId) : []),
    [active, input.threads, input.now, input.environmentId],
  );
  const { inboxCount } = input;
  const tree = useMemo(
    () =>
      resolveForkBotsTab(threads, {
        grouping: lookup,
        inboxCount,
        open: state.open,
        revealed: state.revealed,
        showAll: state.showAll,
        nowMs,
        waiting: forkBotsTabWaiting,
      }),
    [threads, lookup, state, nowMs, inboxCount],
  );
  const searching = input.searching;
  const { queuedThreadKeys } = input;
  const items = useMemo(() => {
    if (!active || searching) return null;
    const ownedEntries = tree.entries.flatMap((entry) => (entry.kind === "owned" ? [entry] : []));
    const ownedItems = new Map(
      buildThreadListRowItems({
        items: ownedEntries.map((entry, index) => ({
          thread: entry.thread,
          variant: "card",
          snoozed: false,
          pinned: entry.thread.pinnedAt != null,
          wokeAt: null,
          isLast: index === ownedEntries.length - 1,
        })),
        pendingTasks: [],
        snoozeLabelNow: input.now,
        queuedThreadKeys,
        resolve: messages,
      }).map((item) => [item.key, item]),
    );
    return tree.entries.flatMap((entry): (ThreadListRowItem | ForkBotsTabItem)[] => {
      if (entry.kind === "bot")
        return [{ type: "list-fork-bot", key: `list-fork-bot:${entry.key}`, entry }];
      if (entry.kind === "quiet")
        return [{ type: "list-fork-bots-quiet", key: `list-fork-bots-quiet:${entry.key}`, entry }];
      const item = ownedItems.get(`list-thread:${entry.key}`);
      // The depth rides on the key, so a row that moves level is a new cell.
      return item?.type === "list-thread"
        ? [{ ...item, key: `${item.key}${DEPTH_SUFFIX}${entry.depth}` }]
        : [];
    });
  }, [active, searching, tree, input.now, queuedThreadKeys, messages]);

  const botByKey = new Map(
    threads.flatMap((thread) => (thread.botId ? [[keyOf(thread), thread]] : [])),
  );
  const ownerOf = (thread: Shell) =>
    thread.botId
      ? thread
      : thread.ownerBotThreadId
        ? botByKey.get(`${thread.environmentId}:${thread.ownerBotThreadId}`)
        : undefined;

  const header =
    active && !input.searching ? (
      <ForkBotsHeader
        bots={regularBots(
          threads.filter((thread) => thread.botId !== null),
          ranked,
        )}
        inboxCount={inboxCount}
        lookup={lookup}
        working={tree.working}
        showAll={state.showAll}
        pane={input.pane}
        onSelectThread={input.onSelectThread}
      />
    ) : null;

  const renderItem = (item: ForkBotsTabItem) =>
    item.type === "list-fork-bot" ? (
      <ForkBotRow
        entry={item.entry}
        bot={lookup(item.entry.thread)}
        nowMs={nowMs}
        now={input.now}
        pane={input.pane}
        showStatus={showStatus}
        snoozePresets={input.resolvedSnoozePresets.get(item.entry.thread.environmentId) ?? []}
        onSelectThread={input.onSelectThread}
        onPinThread={input.onPinThread}
        onUnpinThread={input.onUnpinThread}
        bulkActions={input.bulkActions}
      />
    ) : (
      <ForkBotsQuietRow entry={item.entry} lookup={lookup} pane={input.pane} />
    );

  const frame = (item: Extract<ThreadListRowItem, { type: "list-thread" }>, node: ReactNode) => {
    if (!active) return node;
    if (input.searching) {
      const owner = ownerOf(item.item.thread);
      return (
        <View className="flex-row items-center">
          <View className={input.pane === "sidebar" ? "pl-3" : "pl-5"}>
            <ForkBotIcon bot={owner ? lookup(owner) : null} size={18} />
          </View>
          <View className="min-w-0 flex-1">{node}</View>
        </View>
      );
    }
    const depth = Number(item.key.split(DEPTH_SUFFIX)[1] ?? 0);
    if (depth === 0) return node;
    return (
      <View className="flex-row">
        {Array.from({ length: depth }, (_, level) => (
          <View key={level} className="w-6 items-center">
            <View className="w-px flex-1 bg-subtle-strong" />
          </View>
        ))}
        <View className="min-w-0 flex-1">{node}</View>
      </View>
    );
  };

  return {
    items,
    header,
    renderItem,
    frame,
    /** Rows read these through closures, so a change must reach recycled cells. */
    extraData: active ? { lookup, searching: input.searching } : null,
  };
}

/** The bots the user types to most, one line each. The tree below holds every other one. */
function ForkBotsHeader(props: {
  readonly bots: readonly Shell[];
  readonly inboxCount: (thread: Shell) => number;
  readonly lookup: ReturnType<typeof useForkBotsLookup>;
  readonly working: boolean;
  readonly showAll: boolean;
  readonly pane: "screen" | "sidebar";
  readonly onSelectThread: (thread: Shell) => void;
}) {
  const gt = useGT();
  const gutter = props.pane === "sidebar" ? "px-3" : "px-5";
  return (
    <View className="pb-2">
      <View className={cn("min-h-11 flex-row items-center gap-2", gutter)}>
        {props.bots.length > 0 ? (
          <Text className="text-xs font-t3-medium text-foreground-muted">{gt`Usual bots`}</Text>
        ) : null}
        {props.working ? (
          <View accessible accessibilityLabel={gt`A bot is working`}>
            <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
          </View>
        ) : null}
        <View className="flex-1" />
        <Chip
          label={gt`Show all`}
          icon="eye"
          selected={props.showAll}
          onPress={() => update({ showAll: !props.showAll })}
        />
      </View>
      {props.bots.map((bot) => (
        <Pressable
          key={keyOf(bot)}
          accessibilityRole="button"
          className={cn("min-h-11 flex-row items-center gap-2.5", gutter)}
          onPress={() => props.onSelectThread(bot)}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <ForkBotIcon bot={props.lookup(bot)} size={20} />
          <Text className="min-w-0 flex-1 text-base text-foreground" numberOfLines={1}>
            {bot.title}
          </Text>
          {props.inboxCount(bot) > 0 ? <ForkInboxCount count={props.inboxCount(bot)} /> : null}
        </Pressable>
      ))}
    </View>
  );
}

function Chevron(props: { readonly open: boolean }) {
  return (
    <SymbolView
      name="chevron.down"
      size={12}
      tintColorClassName="accent-foreground-muted"
      type="monochrome"
      style={{ transform: [{ rotate: props.open ? "0deg" : "-90deg" }] }}
    />
  );
}

function ForkBotRow(props: {
  readonly entry: BotEntry;
  readonly bot: ReturnType<ReturnType<typeof useForkBotsLookup>>;
  readonly nowMs: number;
  readonly now: string;
  readonly pane: "screen" | "sidebar";
  readonly showStatus: boolean;
  readonly snoozePresets: ReadonlyArray<SnoozePreset>;
  readonly onSelectThread: (thread: Shell) => void;
  readonly onPinThread: (thread: Shell) => Promise<boolean>;
  readonly onUnpinThread: (thread: Shell) => Promise<boolean>;
  readonly bulkActions: BulkThreadListHandlers;
}) {
  const gt = useGT();
  const m = useMessages();
  const { entry } = props;
  const { thread } = entry;
  const status = resolveThreadListRowStatus(thread);
  const limitLine = forkBotLimitLine(thread, m);
  const statusLine =
    limitLine ?? (props.showStatus && !entry.away ? thread.botReport?.status : undefined);
  const label =
    entry.away || activeForkBotLimit(thread)?.on === null
      ? undefined
      : threadRowStatusLabel(status, {
          goalActive: thread.goal?.status === "active",
          unread: status === "ready" && (threadHasUnseenCompletion(thread) || botReplied(thread)),
        });
  const timestamp = resolveThreadActivityTimestamp(thread) ?? thread.createdAt;
  const snoozable = entry.owned.filter((each) => canSnooze(each, { now: props.now }));
  const finished = entry.owned.filter((each) => resolveThreadListRowStatus(each) === "ready");
  const pinned = thread.pinnedAt != null;
  const sidebarPane = props.pane === "sidebar";
  const quiet = entry.state === "quiet" && label === undefined;
  const actions = [
    { id: "open", title: gt({ context: "verb, open a thread" })`Open`, image: "arrow.up.right" },
    pinned
      ? { id: "unpin", title: gt({ context: "verb, thread action" })`Unpin`, image: "pin.slash" }
      : { id: "pin", title: gt({ context: "verb, thread action" })`Pin`, image: "pin" },
    ...(snoozable.length > 0 && props.snoozePresets.length > 0
      ? [
          {
            id: "snooze",
            title: gt`${plural(
              { count: snoozable.length },
              {
                one: part`Snooze ${{ count: snoozable.length }} thread`,
                other: part`Snooze ${{ count: snoozable.length }} threads`,
              },
            )}`,
            image: "moon",
            subactions: props.snoozePresets.map((preset) => ({
              id: `snooze:${preset.id}`,
              title: preset.label,
              subtitle: preset.whenLabel,
            })),
          },
        ]
      : []),
    ...(finished.length > 0
      ? [
          {
            id: "settle",
            title: gt`${plural(
              { count: finished.length },
              {
                one: part`Settle ${{ count: finished.length }} done`,
                other: part`Settle ${{ count: finished.length }} done`,
              },
            )}`,
            image: "checkmark",
          },
        ]
      : []),
  ];
  const handleAction = (id: string) => {
    if (id === "open") props.onSelectThread(thread);
    else if (id === "pin") void props.onPinThread(thread);
    else if (id === "unpin") void props.onUnpinThread(thread);
    else if (id === "settle") void props.bulkActions.settleThreads(finished);
    else if (id.startsWith("snooze:")) {
      const preset = props.snoozePresets.find((each) => `snooze:${each.id}` === id);
      if (preset) void props.bulkActions.snoozeThreads(snoozable, preset.snoozedUntil);
    }
  };
  return (
    <View className={cn(entry.divider && "border-t border-subtle", entry.divider && "mt-1 pt-1")}>
      <Menu
        shouldOpenOnLongPress
        actions={actions}
        onPressAction={({ nativeEvent }) => handleAction(nativeEvent.event)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[
            props.bot?.name ?? thread.title,
            limitLine ?? thread.botReport?.status,
            entry.inboxCount > 0 ? gt`Inbox` + " " + entry.inboxCount : undefined,
            label?.label ? m(label.label) : undefined,
            entry.away ? gt`In your chats` : undefined,
          ]
            .filter(Boolean)
            .join(", ")}
          // The chevron sits inside this button, so screen readers reach it as an action instead.
          {...(entry.expandable
            ? {
                accessibilityState: { expanded: entry.expanded },
                accessibilityActions: [
                  entry.expanded
                    ? { name: "collapse", label: gt`Collapse` }
                    : { name: "expand", label: gt`Expand` },
                ],
                onAccessibilityAction: () => toggleOpen(entry.key),
              }
            : {})}
          className={cn(
            "min-h-12 flex-row items-center gap-2.5 py-2",
            sidebarPane ? "pr-3" : "pr-5",
          )}
          onPress={() => props.onSelectThread(thread)}
          style={({ pressed }) => ({
            opacity: pressed ? 0.6 : 1,
            paddingLeft: sidebarPane ? 8 + 24 * entry.depth : 12 + 28 * entry.depth,
          })}
        >
          {entry.expandable ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={entry.expanded ? gt`Collapse` : gt`Expand`}
              accessibilityState={{ expanded: entry.expanded }}
              className="w-5 items-center"
              hitSlop={12}
              onPress={() => toggleOpen(entry.key)}
            >
              <Chevron open={entry.expanded} />
            </Pressable>
          ) : (
            <View className="w-5" />
          )}
          <View className={entry.away ? "opacity-50" : undefined}>
            <ForkBotIcon bot={props.bot} size={20} />
          </View>
          <View className={cn("min-w-0 flex-1", entry.away && "opacity-50")}>
            <Text
              className={cn(
                "text-base text-foreground",
                quiet ? "text-foreground-muted" : "font-t3-medium",
              )}
              numberOfLines={1}
            >
              {thread.title}
            </Text>
            {statusLine ? (
              <Text className="text-sm text-foreground-muted" numberOfLines={1}>
                {statusLine}
              </Text>
            ) : null}
          </View>
          {entry.inboxCount > 0 ? (
            <ForkInboxCount count={entry.inboxCount} due={entry.due} />
          ) : null}
          {label ? (
            <ThreadRowStatus
              environmentId={thread.environmentId}
              selected={false}
              value={{ kind: "run", label, timerStartedAt: null }}
            />
          ) : entry.away ? (
            <SymbolView
              name="bubble.left"
              size={13}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
          ) : entry.hiddenOwned > 0 ? (
            <View className="flex-row items-center gap-1">
              <SymbolView
                name="bubble.left"
                size={13}
                tintColorClassName="accent-foreground-muted"
                type="monochrome"
              />
              <Text className="text-xs tabular-nums text-foreground-muted">
                {entry.hiddenOwned}
              </Text>
            </View>
          ) : (
            <Text className="text-xs text-foreground-muted">
              {formatCompactRelativeTime(timestamp, m, props.nowMs)}
            </Text>
          )}
        </Pressable>
      </Menu>
    </View>
  );
}

const QUIET_ICON_LIMIT = 6;

function ForkBotsQuietRow(props: {
  readonly entry: QuietEntry;
  readonly lookup: ReturnType<typeof useForkBotsLookup>;
  readonly pane: "screen" | "sidebar";
}) {
  const gt = useGT();
  const { entry } = props;
  const count = entry.bots.length;
  const sidebarPane = props.pane === "sidebar";
  return (
    <View className={cn(entry.divider && "mt-1 border-t border-subtle pt-1")}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: entry.revealed }}
        accessibilityLabel={
          entry.revealed
            ? gt`Hide quiet bots`
            : gt`${plural(
                { count },
                {
                  one: part`Show ${{ count }} quiet bot`,
                  other: part`Show ${{ count }} quiet bots`,
                },
              )}`
        }
        className={cn("min-h-11 flex-row items-center gap-2 py-2", sidebarPane ? "pr-3" : "pr-5")}
        onPress={() => toggleRevealed(entry.key)}
        style={({ pressed }) => ({
          opacity: pressed ? 0.6 : 1,
          paddingLeft: sidebarPane ? 36 + 24 * entry.depth : 40 + 28 * entry.depth,
        })}
      >
        {entry.bots.slice(0, QUIET_ICON_LIMIT).map((bot) => (
          <View key={keyOf(bot)} style={{ opacity: 0.75 }}>
            <ForkBotIcon bot={props.lookup(bot)} size={16} />
          </View>
        ))}
        <Text className="min-w-0 flex-1 text-sm text-foreground-muted" numberOfLines={1}>
          {entry.revealed
            ? gt`Hide quiet`
            : gt`${plural(
                { count },
                { one: part`${{ count }} quiet`, other: part`${{ count }} quiet` },
              )}`}
        </Text>
        <SymbolView
          name={entry.revealed ? "chevron.up" : "chevron.right"}
          size={12}
          tintColorClassName="accent-foreground-muted"
          type="monochrome"
        />
      </Pressable>
    </View>
  );
}
