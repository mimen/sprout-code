import type { LegendListRef } from "@legendapp/list/react-native";
import { botReplied } from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { canSnooze, type SnoozePreset } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId } from "@t3tools/contracts";
import { part, plural, useGT, useMessages } from "gt-react-native";
import {
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { Pressable, ScrollView, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { Menu } from "../../components/ui/Menu";
import { cn } from "../../lib/cn";
import { relativeTime } from "../../lib/time";
import { useForkBotsLookup } from "../../state/forkBots";
import { useWorkspaceTabsSelector } from "../layout/workspace/WorkspaceTabsContext";
import { ForkBotIcon } from "../threads/forkBotIcon";
import { useThreadRowLayout } from "../threads/thread-row-layout";
import { ThreadRowStatus, threadRowStatusLabel } from "../threads/thread-list-v2-items";
import type { BulkThreadListHandlers } from "../threads/ThreadListSelectionBar";
import {
  buildThreadListV2ListItems,
  threadHasUnseenCompletion,
  type ThreadListV2ListItem,
} from "../threads/threadListV2";
import {
  FORK_BOTS_TAB_TOP_QUIET,
  type ForkBotsTabEntry,
  forkBotsTabPathTo,
  forkBotsTabTreeThreads,
  forkBotsTabWaiting,
  resolveForkBotsTab,
} from "./forkBotsTabTree";

type Shell = EnvironmentThreadShell;
type BotEntry = Extract<ForkBotsTabEntry<Shell>, { kind: "bot" }>;
type QuietEntry = Extract<ForkBotsTabEntry<Shell>, { kind: "quiet" }>;

export type ForkBotsTabItem =
  | { readonly type: "v2-fork-bot"; readonly key: string; readonly entry: BotEntry }
  | { readonly type: "v2-fork-bots-quiet"; readonly key: string; readonly entry: QuietEntry };

export function isForkBotsTabItem(item: { readonly type: string }): item is ForkBotsTabItem {
  return item.type === "v2-fork-bot" || item.type === "v2-fork-bots-quiet";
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
    entry.asks === before.asks &&
    entry.owed === before.owed &&
    entry.due === before.due &&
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

type Tone = "failed" | "approval" | "input" | "due" | "replied";
const TONE_DOT_CLASS = {
  failed: "bg-danger-foreground",
  approval: "bg-warning-foreground",
  due: "bg-warning-foreground",
  input: "bg-adaptive-indigo-600-300",
  replied: "bg-adaptive-sky-600-400",
} satisfies Record<Tone, string>;

/** The strongest thing a docked bot waits on: failures, then approvals, then input. */
function dockTone(bot: Shell, owned: readonly Shell[], due: boolean): Tone {
  const statuses = [bot, ...owned].map(resolveThreadListRowStatus);
  if (statuses.some((status) => status === "failed" || status === "limited")) return "failed";
  if (statuses.includes("approval")) return "approval";
  if (statuses.some((status) => status === "input" || status === "request")) return "input";
  if (due) return "due";
  return botReplied(bot) ? "replied" : "input";
}

/**
 * fork: bots-tab. The Bots tab's tree, its Needs you dock, and the frame that indents owned rows
 * and leads search results with their bot's icon. Inert on every other tab.
 */
export function useForkBotsTab(input: {
  readonly threads: ReadonlyArray<Shell>;
  readonly environmentId: EnvironmentId | null;
  readonly searching: boolean;
  readonly now: string;
  readonly snoozeEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly queuedThreadKeys: ReadonlySet<string>;
  readonly resolvedSnoozePresets: ReadonlyMap<EnvironmentId, ReadonlyArray<SnoozePreset>>;
  readonly listRef: RefObject<LegendListRef | null>;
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
  const scrollTargetRef = useRef<string | null>(null);
  const nowMs = Date.parse(input.now);
  // The compiler leaves these unmemoized, and Home re-renders while scrolling; without this every
  // scroll frame rebuilds the tree and the dock's chips.
  const threads = useMemo(
    () => (active ? forkBotsTabTreeThreads(input.threads, input.now, input.environmentId) : []),
    [active, input.threads, input.now, input.environmentId],
  );
  const tree = useMemo(
    () =>
      resolveForkBotsTab(threads, {
        grouping: lookup,
        open: state.open,
        revealed: state.revealed,
        showAll: state.showAll,
        nowMs,
        waiting: forkBotsTabWaiting,
      }),
    [threads, lookup, state, nowMs],
  );
  const searching = input.searching;
  const { snoozeEnvironmentIds, queuedThreadKeys } = input;
  const items = useMemo(() => {
    if (!active || searching) return null;
    const ownedEntries = tree.entries.flatMap((entry) => (entry.kind === "owned" ? [entry] : []));
    const ownedItems = new Map(
      buildThreadListV2ListItems({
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
        snoozeEnvironmentIds,
        queuedThreadKeys,
        resolve: messages,
      }).map((item) => [item.key, item]),
    );
    return tree.entries.flatMap((entry): (ThreadListV2ListItem | ForkBotsTabItem)[] => {
      if (entry.kind === "bot")
        return [{ type: "v2-fork-bot", key: `v2-fork-bot:${entry.key}`, entry }];
      if (entry.kind === "quiet")
        return [{ type: "v2-fork-bots-quiet", key: `v2-fork-bots-quiet:${entry.key}`, entry }];
      const item = ownedItems.get(`v2-thread:${entry.key}`);
      // The depth rides on the key, so a row that moves level is a new cell.
      return item?.type === "v2-thread"
        ? [{ ...item, key: `${item.key}${DEPTH_SUFFIX}${entry.depth}` }]
        : [];
    });
  }, [active, searching, tree, input.now, snoozeEnvironmentIds, queuedThreadKeys, messages]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the native list once the bot a dock chip opened has a row
  useEffect(() => {
    const target = scrollTargetRef.current;
    const index = target === null ? -1 : (items?.findIndex((item) => item.key === target) ?? -1);
    if (index < 0) return;
    scrollTargetRef.current = null;
    void input.listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.2 });
  }, [items, input.listRef]);

  const botByKey = new Map(
    threads.flatMap((thread) => (thread.botId ? [[keyOf(thread), thread]] : [])),
  );
  const ownerOf = (thread: Shell) =>
    thread.botId
      ? thread
      : thread.ownerBotThreadId
        ? botByKey.get(`${thread.environmentId}:${thread.ownerBotThreadId}`)
        : undefined;

  const openBot = (bot: Shell) => {
    const open = new Set(state.open);
    for (const key of [...forkBotsTabPathTo(threads, bot, lookup), keyOf(bot)]) open.add(key);
    update({ open });
    scrollTargetRef.current = `v2-fork-bot:${keyOf(bot)}`;
  };

  const header =
    active && !input.searching ? (
      <ForkBotsDock
        bots={tree.needsYou}
        toneOf={(bot) =>
          dockTone(
            bot,
            tree.waitingOwned(bot),
            tree.entries.some((entry) => entry.kind === "bot" && entry.thread === bot && entry.due),
          )
        }
        lookup={lookup}
        showAll={state.showAll}
        onOpenBot={openBot}
      />
    ) : null;

  const renderItem = (item: ForkBotsTabItem) =>
    item.type === "v2-fork-bot" ? (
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

  const frame = (item: Extract<ThreadListV2ListItem, { type: "v2-thread" }>, node: ReactNode) => {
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

function ForkBotsDock(props: {
  readonly bots: readonly Shell[];
  readonly toneOf: (bot: Shell) => Tone;
  readonly lookup: ReturnType<typeof useForkBotsLookup>;
  readonly showAll: boolean;
  readonly onOpenBot: (bot: Shell) => void;
}) {
  const gt = useGT();
  const count = props.bots.length;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingBottom: 8,
        gap: 8,
        alignItems: "center",
      }}
    >
      {count > 0 ? (
        <View
          accessible
          accessibilityLabel={gt`${plural(
            { count },
            {
              one: part`${{ count }} bot needs you`,
              other: part`${{ count }} bots need you`,
            },
          )}`}
          className="min-h-8 flex-row items-center gap-2 rounded-2xl bg-subtle px-3"
        >
          <Text className="text-sm text-foreground-muted">{gt`Needs you`}</Text>
          <Text className="text-sm font-t3-bold tabular-nums text-foreground">{count}</Text>
        </View>
      ) : null}
      {props.bots.map((bot) => {
        const file = props.lookup(bot);
        return (
          <Pressable
            key={keyOf(bot)}
            accessibilityRole="button"
            accessibilityLabel={gt`Show ${{ name: file?.name ?? bot.title }}`}
            className="size-9 items-center justify-center rounded-xl bg-card"
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            onPress={() => props.onOpenBot(bot)}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
          >
            <ForkBotIcon bot={file} size={18} />
            <View
              className={cn(
                "absolute -right-0.5 -top-0.5 size-2.5 rounded-full",
                TONE_DOT_CLASS[props.toneOf(bot)],
              )}
            />
          </Pressable>
        );
      })}
      <Chip
        label={gt`Show all`}
        icon="eye"
        selected={props.showAll}
        onPress={() => update({ showAll: !props.showAll })}
      />
    </ScrollView>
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

function CountPill(props: {
  readonly label: string;
  readonly due: boolean;
  readonly outlined?: boolean;
  readonly children: number;
}) {
  return (
    <View
      accessible
      accessibilityLabel={props.label}
      className={cn(
        "h-5 min-w-5 flex-row items-center justify-center gap-0.5 rounded-full px-1.5",
        props.outlined
          ? props.due
            ? "border border-warning-foreground"
            : "border border-border"
          : props.due
            ? "bg-warning-foreground/20"
            : "bg-subtle-strong",
      )}
    >
      {/* Owed to-dos carry a checklist so they never read as a second asks count. */}
      {props.outlined ? (
        <SymbolView
          name={{ ios: "checklist", android: "check" }}
          size={10}
          tintColorClassName={props.due ? "accent-warning-foreground" : "accent-foreground-muted"}
          type="monochrome"
        />
      ) : null}
      <Text
        className={cn(
          "text-xs font-t3-medium tabular-nums",
          props.due ? "text-warning-foreground" : "text-foreground-muted",
        )}
      >
        {props.children}
      </Text>
    </View>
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
  const label = threadRowStatusLabel(status, {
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
  const asksLabel = gt`${plural(
    { count: entry.asks },
    {
      one: part`${{ count: entry.asks }} decision waiting on you`,
      other: part`${{ count: entry.asks }} decisions waiting on you`,
    },
  )}`;
  const owedLabel = gt`${plural(
    { count: entry.owed },
    {
      one: part`${{ count: entry.owed }} to-do only you can do`,
      other: part`${{ count: entry.owed }} to-dos only you can do`,
    },
  )}`;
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
            thread.botReport?.status,
            entry.asks > 0 ? asksLabel : undefined,
            entry.owed > 0 ? owedLabel : undefined,
            label?.label ? m(label.label) : undefined,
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
            entry.depth === 1 ? (sidebarPane ? "pl-8" : "pl-10") : sidebarPane ? "pl-2" : "pl-3",
          )}
          onPress={() => props.onSelectThread(thread)}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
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
          <ForkBotIcon bot={props.bot} size={20} />
          <View className="min-w-0 flex-1">
            <Text
              className={cn(
                "text-base text-foreground",
                quiet ? "text-foreground-muted" : "font-t3-medium",
              )}
              numberOfLines={1}
            >
              {thread.title}
            </Text>
            {props.showStatus && thread.botReport?.status ? (
              <Text className="text-sm text-foreground-muted" numberOfLines={1}>
                {thread.botReport.status}
              </Text>
            ) : null}
          </View>
          {entry.asks > 0 ? (
            <CountPill due={entry.due} label={asksLabel}>
              {entry.asks}
            </CountPill>
          ) : null}
          {entry.owed > 0 ? (
            <CountPill outlined due={entry.due && entry.asks === 0} label={owedLabel}>
              {entry.owed}
            </CountPill>
          ) : null}
          {label ? (
            <ThreadRowStatus
              environmentId={thread.environmentId}
              selected={false}
              value={{ kind: "run", label, timerStartedAt: null }}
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
              {relativeTime(timestamp, props.nowMs, m)}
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
  const top = entry.key === FORK_BOTS_TAB_TOP_QUIET;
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
        className={cn(
          "min-h-11 flex-row items-center gap-2 py-2",
          sidebarPane ? "pr-3" : "pr-5",
          top ? (sidebarPane ? "pl-9" : "pl-10") : sidebarPane ? "pl-[60px]" : "pl-[68px]",
        )}
        onPress={() => toggleRevealed(entry.key)}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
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
