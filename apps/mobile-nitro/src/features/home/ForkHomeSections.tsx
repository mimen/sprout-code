import {
  type BotSectionEntry,
  resolveBotsSection,
  splitBotThreads,
  splitNeedsYou,
} from "@t3tools/client-runtime/state/fork-bots-section";
import { FORK_INBOX_KIND_COLORS } from "@t3tools/client-runtime/state/fork-inbox-phone";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ForkBot, ProjectId } from "@t3tools/contracts";
import { msg } from "gt-i18n";
import { useMemo, useState } from "react";
import { Text, View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { useForkBotRanking, useForkBots } from "../../state/forkBots.ts";
import { useForkInboxCount } from "../../state/forkInboxList.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { ForkBotIcon } from "./ForkBotIcon.tsx";
import { ForkInboxCount } from "./ForkInboxCount.tsx";

type Shell = EnvironmentThreadShell;
type Entry = Exclude<BotSectionEntry<Shell>, { kind: "owned" }>;

export interface ForkHeaderRow {
  readonly kind: "needs" | "bots";
  readonly count: number | null;
  readonly expanded: boolean;
  readonly working: boolean;
  readonly showAll: boolean;
  readonly sidebarPane: boolean;
  readonly onToggle: () => void;
  readonly onShowAll: () => void;
}

export interface ForkBotRow {
  readonly entry: Entry;
  readonly bot: ForkBot | null;
  readonly inboxCount: number;
  readonly selected: boolean;
  readonly sidebarPane: boolean;
  readonly onOpen: (thread: Shell) => void;
  readonly onToggleGroup: (name: string) => void;
}

export interface ForkInboxRow {
  readonly count: number;
  readonly sidebarPane: boolean;
  readonly onPress: () => void;
}

export type ForkHomeRow =
  | { readonly type: "forkInbox"; readonly key: string; readonly data: ForkInboxRow }
  | { readonly type: "forkHeader"; readonly key: string; readonly data: ForkHeaderRow }
  | { readonly type: "forkBot"; readonly key: string; readonly data: ForkBotRow };

const keyOf = (thread: Shell) => `${thread.environmentId}:${thread.id}`;
const toggled = (keys: ReadonlySet<string>, key: string) => {
  const next = new Set(keys);
  if (!next.delete(key)) next.add(key);
  return next;
};
const NO_ROWS: readonly ForkHomeRow[] = [];
const NO_THREADS: readonly Shell[] = [];

/**
 * fork: bots. Chats in three parts, as in the web sidebar: what waits on the user, the bots, and
 * every other thread. A bot the user is chatting with is one of their threads.
 */
export function useForkHomeSections(input: {
  readonly threads: readonly Shell[];
  /** Off while the list is a search, which shows what it matches in one list. */
  readonly enabled: boolean;
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
  }> | null;
  readonly now: string;
  readonly inboxCount: (thread: Shell) => number;
  /** While the list is on screen its order of usual bots stays put. */
  readonly visible: boolean;
  readonly selectedThreadKey: string | null;
  readonly sidebarPane: boolean;
  readonly onOpen: (thread: Shell) => void;
  readonly onOpenInbox: () => void;
}) {
  const { threads, enabled, environmentId, projectRefs, now, inboxCount } = input;
  const { selectedThreadKey, sidebarPane, onOpen } = input;
  const [needsOpen, setNeedsOpen] = useState(true);
  const [botsOpen, setBotsOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set());
  const { waiting, rest, bots } = useMemo(() => {
    if (!enabled) return { waiting: NO_THREADS, rest: threads, bots: NO_THREADS };
    const split = splitBotThreads(threads);
    const needs = splitNeedsYou(split.others, {
      now,
      inScope: (thread) =>
        (environmentId === null || thread.environmentId === environmentId) &&
        (projectRefs === null ||
          projectRefs.some(
            (ref) =>
              ref.environmentId === thread.environmentId && ref.projectId === thread.projectId,
          )),
    });
    return {
      ...needs,
      // Bots belong to no project the user filters by.
      bots:
        projectRefs !== null
          ? NO_THREADS
          : split.bots.filter(
              (thread) =>
                thread.archivedAt === null &&
                (environmentId === null || thread.environmentId === environmentId),
            ),
    };
  }, [enabled, threads, environmentId, projectRefs, now]);
  const files = useForkBots(bots);
  const ranked = useForkBotRanking(bots, input.visible);
  const rankedKey = ranked.join("\n");
  const section = useMemo(() => {
    if (bots.length === 0) return null;
    return resolveBotsSection(bots, {
      expanded: botsOpen,
      showAll,
      routeThreadKey: selectedThreadKey,
      nowMs: Date.parse(now),
      ranked: rankedKey.split("\n").filter(Boolean),
      inboxCounts: new Map(
        bots.flatMap((thread) => {
          const count = inboxCount(thread);
          return count > 0 ? [[keyOf(thread), { count, overdue: false }] as const] : [];
        }),
      ),
      grouping: (thread) => files.get(`${thread.environmentId}\n${thread.botId}`) ?? null,
      expandedGroups: openGroups,
      revealedGroups: openGroups,
    });
  }, [bots, botsOpen, showAll, selectedThreadKey, now, rankedKey, inboxCount, files, openGroups]);

  const needsRows = useMemo(
    (): readonly ForkHomeRow[] =>
      waiting.length === 0
        ? NO_ROWS
        : [
            {
              type: "forkHeader",
              key: "fork-needs-you",
              data: {
                kind: "needs",
                count: waiting.length,
                expanded: needsOpen,
                working: false,
                showAll: false,
                sidebarPane,
                onToggle: () => setNeedsOpen((open) => !open),
                onShowAll: () => {},
              },
            },
          ],
    [waiting.length, needsOpen, sidebarPane],
  );
  const botRows = useMemo((): readonly ForkHomeRow[] => {
    if (section === null) return NO_ROWS;
    return [
      {
        type: "forkHeader",
        key: "fork-bots",
        data: {
          kind: "bots",
          count: null,
          expanded: botsOpen,
          working: section.working,
          showAll,
          sidebarPane,
          onToggle: () => setBotsOpen((open) => !open),
          onShowAll: () => setShowAll((all) => !all),
        },
      },
      ...section.entries.flatMap((entry): ForkHomeRow[] => {
        if (entry.kind === "owned") return [];
        const thread = entry.kind === "row" ? entry.row.thread : entry.group.iconThread;
        const group = entry.kind === "row" ? entry.row.group : entry.group;
        return [
          {
            type: "forkBot",
            key:
              entry.kind === "row" ? `fork-bot:${keyOf(thread)}` : `fork-bots:${entry.group.key}`,
            data: {
              entry,
              bot: files.get(`${thread.environmentId}\n${thread.botId}`) ?? null,
              inboxCount:
                group && !group.open
                  ? group.inbox.count
                  : entry.kind === "row" && !entry.row.away
                    ? inboxCount(thread)
                    : 0,
              selected: entry.kind === "row" && selectedThreadKey === keyOf(thread),
              sidebarPane,
              onOpen,
              onToggleGroup: (key) => setOpenGroups((open) => toggled(open, key)),
            },
          },
        ];
      }),
    ];
  }, [section, botsOpen, showAll, sidebarPane, files, inboxCount, selectedThreadKey, onOpen]);
  const total = useForkInboxCount();
  const { onOpenInbox } = input;
  const inboxRows = useMemo(
    (): readonly ForkHomeRow[] =>
      enabled
        ? [
            {
              type: "forkInbox",
              key: "fork-inbox",
              data: { count: total, sidebarPane, onPress: onOpenInbox },
            },
          ]
        : NO_ROWS,
    [enabled, total, sidebarPane, onOpenInbox],
  );
  return {
    /** The way to the Inbox, which leads the list. */
    inboxRows,
    /** The list without them. */
    rest,
    waiting: needsOpen ? waiting : NO_THREADS,
    needsRows,
    botRows,
  };
}

export const sameForkInbox = (
  left: { readonly data: ForkInboxRow },
  right: { readonly data: ForkInboxRow },
) =>
  left.data.count === right.data.count &&
  left.data.sidebarPane === right.data.sidebarPane &&
  left.data.onPress === right.data.onPress;

export const sameForkHeader = (
  left: { readonly data: ForkHeaderRow },
  right: { readonly data: ForkHeaderRow },
) =>
  left.data.kind === right.data.kind &&
  left.data.count === right.data.count &&
  left.data.expanded === right.data.expanded &&
  left.data.working === right.data.working &&
  left.data.showAll === right.data.showAll &&
  left.data.sidebarPane === right.data.sidebarPane;

export function sameForkBot(
  left: { readonly data: ForkBotRow },
  right: { readonly data: ForkBotRow },
) {
  const [a, b] = [left.data, right.data];
  if (
    a.bot !== b.bot ||
    a.inboxCount !== b.inboxCount ||
    a.selected !== b.selected ||
    a.sidebarPane !== b.sidebarPane
  )
    return false;
  const groups = [a, b].map(({ entry }) => (entry.kind === "row" ? entry.row.group : entry.group));
  if (
    groups[0]?.label !== groups[1]?.label ||
    groups[0]?.open !== groups[1]?.open ||
    groups[0]?.working !== groups[1]?.working ||
    groups[0]?.notices.join() !== groups[1]?.notices.join()
  )
    return false;
  if (a.entry.kind !== "row" || b.entry.kind !== "row") return a.entry.kind === b.entry.kind;
  const [x, y] = [a.entry.row, b.entry.row];
  return (
    x.thread.id === y.thread.id &&
    x.thread.title === y.thread.title &&
    x.state === y.state &&
    x.dimmed === y.dimmed &&
    x.away === y.away &&
    x.depth === y.depth &&
    x.gutter === y.gutter
  );
}

/** The way to the Inbox, from the list that also leads to the bots. */
export function ForkInboxLink(props: ForkInboxRow) {
  const m = useMessages();
  const theme = useTheme();
  const inset = props.sidebarPane ? 12 : 20;
  return (
    <Pressable
      onPress={props.onPress}
      layout={{
        minHeight: 48,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingLeft: inset,
        paddingRight: inset,
      }}
    >
      <Icon name="tray" size={20} color={theme.icon} />
      <Text
        fontSize={16}
        fontWeight="medium"
        color={props.sidebarPane ? theme.drawerForeground : theme.foreground}
        layout={{ flex: 1 }}
      >
        {m(msg("Inbox"))}
      </Text>
      {props.count > 0 ? (
        <View
          layout={{
            height: 20,
            minWidth: 20,
            alignItems: "center",
            justifyContent: "center",
            paddingHorizontal: 6,
          }}
          style={{ background: FORK_INBOX_KIND_COLORS.decision![0], cornerRadius: 10 }}
        >
          <Text fontSize={12} fontWeight="medium" color="#ffffff">
            {String(props.count)}
          </Text>
        </View>
      ) : null}
      <Icon name="chevron.right" size={12} color={theme.iconMuted} />
    </Pressable>
  );
}

export function ForkSectionHeader(props: ForkHeaderRow) {
  const m = useMessages();
  const theme = useTheme();
  const color = props.sidebarPane ? theme.drawerForegroundMuted : theme.muted;
  const inset = props.sidebarPane ? 12 : 20;
  return (
    <View
      layout={{
        flexDirection: "row",
        alignItems: "center",
        minHeight: 44,
        paddingLeft: inset,
        paddingRight: inset,
        gap: 8,
      }}
    >
      <Pressable
        onPress={props.onToggle}
        layout={{ flex: 1, flexDirection: "row", alignItems: "center", minHeight: 44, gap: 8 }}
      >
        <Text fontSize={13} fontWeight="medium" color={color}>
          {props.kind === "needs"
            ? m(msg({ context: "sidebar section, threads waiting on the user" })`Needs you`)
            : m(msg({ context: "navigation tab, list of bot threads" })`Bots`)}
        </Text>
        {props.working ? <ActivityIndicator layout={{ width: 12, height: 12 }} /> : null}
        <View layout={{ flex: 1 }} />
        {props.count === null ? null : (
          <Text fontSize={13} color={color}>
            {String(props.count)}
          </Text>
        )}
      </Pressable>
      {/* The web shows this on hover, which a phone has none of, so it waits for an open section. */}
      {props.kind === "bots" && props.expanded ? (
        <View layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <Icon name={props.showAll ? "eye.slash" : "eye"} size={15} color={color} />
          <MenuOverlay
            items={[]}
            accessibilityTitle={props.showAll ? m(msg("Hide quiet bots")) : m(msg("Show all"))}
            onSelect={() => {}}
            onPress={props.onShowAll}
          />
        </View>
      ) : null}
      <Pressable
        onPress={props.onToggle}
        layout={{ height: 44, justifyContent: "center", alignItems: "flex-end", width: 24 }}
      >
        <Icon name={props.expanded ? "chevron.down" : "chevron.right"} size={12} color={color} />
      </Pressable>
    </View>
  );
}

const FADED = 0.5;

export function ForkBotListRow(props: ForkBotRow) {
  const theme = useTheme();
  const { entry } = props;
  const row = entry.kind === "row" ? entry.row : null;
  const group = row ? row.group : entry.kind === "group-header" ? entry.group : undefined;
  const away = row?.away === true;
  const opacity = away ? FADED : 1;
  const notice = group && !group.open ? group.notices[0] : row?.state;
  const dot =
    notice === "failed"
      ? theme.danger
      : notice === "asking"
        ? theme.input
        : notice === "replied"
          ? theme.working
          : null;
  const working = group && !group.open ? group.working : row?.state === "working";
  const foreground = props.sidebarPane ? theme.drawerForeground : theme.foreground;
  const muted = props.sidebarPane ? theme.drawerForegroundMuted : theme.muted;
  const inset = props.sidebarPane ? 12 : 20;
  const depth = row?.depth ?? 0;
  return (
    <View
      layout={{
        flexDirection: "row",
        alignItems: "center",
        minHeight: 44,
        // A nested bot's chevron hangs left of its level, so its icon lines up with its siblings'.
        paddingLeft: inset + depth * 24 - (group && depth > 0 ? 28 : 0),
        paddingRight: inset,
      }}
      style={props.selected ? { background: theme.subtle, cornerRadius: 12 } : undefined}
    >
      {group ? (
        <Pressable
          onPress={() => props.onToggleGroup(group.key)}
          layout={{ width: 28, height: 44, justifyContent: "center" }}
        >
          <Icon name={group.open ? "chevron.down" : "chevron.right"} size={12} color={muted} />
        </Pressable>
      ) : row?.gutter ? (
        <View layout={{ width: 28 }} />
      ) : null}
      <Pressable
        onPress={() => (row ? props.onOpen(row.thread) : group && props.onToggleGroup(group.key))}
        layout={{ flex: 1, flexDirection: "row", alignItems: "center", minHeight: 44, gap: 10 }}
      >
        <ForkBotIcon bot={props.bot} size={18} opacity={opacity} />
        <Text
          fontSize={16}
          color={row?.dimmed ? muted : foreground}
          numberOfLines={1}
          layout={{ flex: 1 }}
          style={{ opacity }}
        >
          {row ? row.thread.title : (group?.label ?? "")}
        </Text>
        <ForkInboxCount count={props.inboxCount} color={muted} />
        {away ? <Icon name="bubble.left" size={13} color={muted} /> : null}
        {dot ? (
          <View layout={{ width: 8, height: 8 }} style={{ background: dot, cornerRadius: 4 }} />
        ) : working ? (
          <ActivityIndicator layout={{ width: 12, height: 12 }} />
        ) : null}
      </Pressable>
    </View>
  );
}
