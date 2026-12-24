import { Button } from "./ui/button";
import { BotInboxBadge } from "./sidebar/ForkInboxBadge";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { isForkBotChatting } from "@t3tools/contracts/forkBots";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { useForkInboxCounts } from "./Sidebar.forkInbox";
import { T, useGT } from "gt-react";
import {
  CalendarClockIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  EllipsisIcon,
  PinIcon,
  EyeIcon,
  EyeOffIcon,
  HistoryIcon,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { ForkBotIcon, SidebarBotIcon } from "./ForkBotIcon";
export { ForkBotIcon } from "./ForkBotIcon";
import { useRef, useState } from "react";

import { useLocalStorage } from "../hooks/useLocalStorage";
import { useNowMinute } from "../hooks/useNowMinute";
import { useClientSettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import {
  useForkBot,
  useForkBotNextRuns,
  useForkBotRanking,
  refreshForkBotRanking,
  useForkBotsLookup,
  useForkBotsPrefetch,
  useStartForkBotSessions,
  startForkBotGroup,
  confirmForkBotSessions,
  availableBotSessions,
} from "../state/forkBots";
import { readLocalApi } from "../localApi";
import { readEnvironmentScope } from "../state/session";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import {
  type BotGrouping,
  type BotGroupView,
  type BotNotice,
  type BotSectionRow,
  type BotThread,
  type BotInboxCount,
  botRowState,
  botSuggestions,
  resolveBotsSection,
  ownedThreadsByBot,
  botRails,
  type BotRail,
} from "@t3tools/client-runtime/state/fork-bots-section";
import type { SidebarListItem, SidebarListMarker } from "./Sidebar.logic";
import { ScheduledRelativeLabel } from "./settings/ScheduledRelativeLabel";
import { type ForkBotRowView } from "./sidebar/forkBotRow";
import { RelativeTimeLabel } from "./sidebar/SidebarThreadRow";
import { SortableSidebarMarker } from "./sidebar/SidebarListMarkers";
import {
  FORK_BOT_DEFAULT_STORED_LAYOUT,
  forkBotStoredLayout,
  resolveSidebarRowLayout,
  type SidebarRowToken,
} from "./sidebar/sidebarRowLayout";
import { ForkBotDirectory } from "./ForkBotDirectory";
import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuCheckboxItem, MenuSeparator } from "./ui/menu";
import { Spinner } from "./ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

const BOTS_ACTIVITY_KEY = "t3code:sidebar:bot-activity";
const BOT_GROUPS_EXPANDED_KEY = "t3code:sidebar:bot-groups-expanded";
const BOT_GROUPS_REVEALED_KEY = "t3code:sidebar:bot-groups-revealed";
const BOTS_NEST_OWNED_KEY = "t3code:sidebar:bots-nest-owned";
const GroupKeys = Schema.Array(Schema.String);

const botGroupMarker = (key: string): SidebarListMarker => `bot-group:${key}`;

const DEFAULT_ROW_LAYOUT = resolveSidebarRowLayout({}, FORK_BOT_DEFAULT_STORED_LAYOUT);
const ROW_TOKENS = (["top", "middle", "bottom", "hidden"] as const).flatMap(
  (line) => DEFAULT_ROW_LAYOUT[line],
);
const namesBot = ({ id }: SidebarRowToken) => id === "botIcon" || id === "title" || id === "spacer";
const REGULAR_ROW_LAYOUT = {
  ...DEFAULT_ROW_LAYOUT,
  top: ROW_TOKENS.filter(namesBot),
  middle: [],
  bottom: [],
  hidden: ROW_TOKENS.filter((token) => !namesBot(token)),
};
const threadKeyOf = (thread: BotThread) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** An owned thread under its bot keeps its own status and drops the bot-only items. */
const OWNED_ROW_VIEW = {
  indent: 1,
  dimmed: false,
  urgent: true,
  status: null,
  item: () => null,
  tooltipLine: null,
} satisfies ForkBotRowView;

/**
 * `nestable` are the open threads that may move under their owning bot while nesting is on.
 * Only the ones the section actually lists leave their own sections, so none drops out of sight.
 */
export function useBotsSection(
  bots: readonly EnvironmentThreadShell[],
  routeThreadKey: string | null,
  nestable: readonly EnvironmentThreadShell[],
) {
  const [expanded, setExpanded] = useLocalStorage(BOTS_ACTIVITY_KEY, false, Schema.Boolean);
  const [kept, setKept] = useLocalStorage("t3code:sidebar:kept-bots", [], GroupKeys);
  const [dismissed, setDismissed] = useLocalStorage("t3code:sidebar:dismissed-bots", [], GroupKeys);
  const [suggest, setSuggest] = useLocalStorage(
    "t3code:sidebar:bot-suggestions",
    true,
    Schema.Boolean,
  );
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [nestOwned, setNestOwned] = useLocalStorage(BOTS_NEST_OWNED_KEY, false, Schema.Boolean);
  const [showAll, setShowAll] = useState(false);
  const [expandedGroups, setExpandedGroups] = useLocalStorage(
    BOT_GROUPS_EXPANDED_KEY,
    [],
    GroupKeys,
  );
  const [revealedGroups, setRevealedGroups] = useLocalStorage(
    BOT_GROUPS_REVEALED_KEY,
    [],
    GroupKeys,
  );
  useForkBotsPrefetch();
  const grouping = useForkBotsLookup(bots);
  const nextRunAt = useForkBotNextRuns(bots);
  const layout = resolveSidebarRowLayout(
    forkBotStoredLayout(useClientSettings((settings) => settings.forkBotRowLayoutV2)),
    FORK_BOT_DEFAULT_STORED_LAYOUT,
  );
  // The minute tick is a UTC time with its `Z` cut off.
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  const inboxCounts = useForkInboxCounts();
  const { ranked, lists } = useForkBotRanking(bots, hovered || focused);
  // Needs you and Snoozed already have their own rows for those conversations.
  const availableChats = new Set(nestable.filter(isForkBotChatting).map(threadKeyOf));
  const home = bots.filter(
    (thread) => !isForkBotChatting(thread) || availableChats.has(threadKeyOf(thread)),
  );
  const section = resolveBotsSection(home, {
    inboxCounts,
    expanded,
    showAll,
    routeThreadKey,
    nowMs,
    grouping,
    expandedGroups: new Set(expandedGroups),
    revealedGroups: new Set(revealedGroups),
    owned: nestOwned ? ownedThreadsByBot(nestable.filter((t) => !t.botId)) : undefined,
  });
  const groupHeaders = new Map<string, BotGroupView<EnvironmentThreadShell>>();
  const ownedViews = new Map<string, ForkBotRowView>();
  const rails = botRails(section.entries);
  const railByKey = new Map<string, BotRail>();
  const listItems = section.entries.map((entry, index): SidebarListItem => {
    if (entry.kind === "owned") {
      const key = threadKeyOf(entry.thread);
      ownedViews.set(key, {
        ...OWNED_ROW_VIEW,
        indent: entry.depth,
        rail: rails[index]!,
      });
      return { kind: "thread", key, section: "bots" };
    }
    if (entry.kind === "row") {
      railByKey.set(threadKeyOf(entry.row.thread), rails[index]!);
      return { kind: "thread", key: threadKeyOf(entry.row.thread), section: "bots" };
    }
    groupHeaders.set(botGroupMarker(entry.group.key), entry.group);
    return { kind: "marker", marker: botGroupMarker(entry.group.key) };
  });
  const toggleGroup = (key: string) =>
    setExpandedGroups((keys) =>
      keys.includes(key) ? keys.filter((open) => open !== key) : [...keys, key],
    );
  const toggleReveal = (key: string) =>
    setRevealedGroups((keys) =>
      keys.includes(key) ? keys.filter((shown) => shown !== key) : [...keys, key],
    );
  const nestedKeys = new Set([...ownedViews.keys(), ...availableChats]);
  const listed = new Set(section.ordered.map(threadKeyOf));
  const suggestions =
    !expanded && suggest
      ? botSuggestions(bots, ranked, lists, { nowMs, routeThreadKey, kept, dismissed }).filter(
          ({ thread }) => !listed.has(threadKeyOf(thread)),
        )
      : [];
  const rowsByKey = new Map(section.rows.map((row) => [threadKeyOf(row.thread), row]));
  return {
    ...section,
    inboxCounts,
    inboxTotal: Array.from(inboxCounts.values()).reduce((sum, entry) => sum + entry.count, 0),
    threads: bots,
    /** The bots listed only here. */
    home,
    grouping,
    lists,
    suggestions,
    kept,
    dismissed,
    suggest,
    setSuggest,
    setHovered,
    setFocused,
    toggleKeep: (key: string) =>
      setKept((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [key, ...keys])),
    dismiss: (key: string) => {
      setKept((keys) => keys.filter((k) => k !== key));
      setDismissed((keys) => [...keys, key]);
    },
    restore: () => setDismissed([]),
    expanded,
    showAll,
    listItems,
    layout: expanded ? layout : REGULAR_ROW_LAYOUT,
    groupHeaders,
    groupsKey: `${nestOwned}\n${expandedGroups.join("\n")}\n\n${revealedGroups.join("\n")}`,
    nestOwned,
    toggleNestOwned: () => setNestOwned((value) => !value),
    /** A list with the threads nested here taken out. */
    withoutNested: (list: readonly EnvironmentThreadShell[]) =>
      nestedKeys.size === 0 ? list : list.filter((thread) => !nestedKeys.has(threadKeyOf(thread))),
    toggleGroup,
    toggleReveal,
    toggle: () => {
      if (!expanded) refreshForkBotRanking(bots);
      setExpanded(!expanded);
    },
    toggleShowAll: () => setShowAll((value) => !value),
    /** The bot-only parts of one bot thread's row. */
    rowView: (thread: EnvironmentThreadShell): ForkBotRowView => {
      const key = threadKeyOf(thread);
      const owned = ownedViews.get(key);
      if (owned) return owned;
      const inbox = inboxCounts.get(key) ?? { count: 0, overdue: false };
      const view = sidebarBotRow(thread, {
        row: rowsByKey.get(key),
        inbox,
        nowMs,
        grouping,
        nextRunAt,
        onToggleGroup: toggleGroup,
        onToggleReveal: toggleReveal,
      });
      // Closed, only a bot stopped on something the Inbox does not list says so.
      if (!expanded)
        return {
          ...view,
          dimmed: false,
          status: null,
          urgent: view.urgent && inbox.count === 0,
          label: (
            <span className="min-w-0 truncate text-start text-sm text-sidebar-foreground">
              {thread.title}
            </span>
          ),
        };
      const rail = railByKey.get(key);
      return rail ? { ...view, rail } : view;
    },
  };
}

interface BotsProps {
  readonly section: ReturnType<typeof useBotsSection>;
  readonly onOpenThread: (ref: ScopedThreadRef) => void;
}

const heading = "px-3 pt-1 pb-0.5 text-xs font-medium text-sidebar-muted-foreground";

export function BotsEnd({ section, onOpenThread }: BotsProps) {
  const gt = useGT();
  return (
    <SortableSidebarMarker
      marker="bots-end"
      data-testid="sidebar-bots-end"
      className="mb-2 rounded-b-lg bg-sidebar-control-surface pb-1.5"
    >
      {section.suggestions.length > 0 ? (
        <div
          onPointerEnter={() => section.setHovered(true)}
          onPointerLeave={() => section.setHovered(false)}
          onFocus={() => section.setFocused(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) section.setFocused(false);
          }}
        >
          <div className={heading}>
            <T>Suggested</T>
          </div>
          <div className="max-h-[22vh] overflow-y-auto px-1">
            {section.suggestions.map(({ thread, recommendation }) => {
              const key = threadKeyOf(thread);
              const bot = section.grouping(thread);
              const name = bot?.name ?? thread.title;
              const kept = section.kept.includes(key);
              const typed = section.lists
                .find((list) => list.environmentId === thread.environmentId)
                ?.typed?.find((item) => item.threadId === thread.id);
              return (
                <div
                  key={key}
                  className="group/pick flex items-center rounded-md pe-1 hover:bg-foreground/5"
                >
                  <button
                    type="button"
                    className="flex min-h-7.5 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-start text-sm text-sidebar-foreground"
                    onClick={() => onOpenThread(scopeThreadRef(thread.environmentId, thread.id))}
                  >
                    <ForkBotIcon bot={bot} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{name}</span>
                      {recommendation ? (
                        <span className="block text-xs text-sidebar-muted-foreground">
                          {recommendation.reason}
                        </span>
                      ) : null}
                    </span>
                    {kept ? (
                      <PinIcon aria-hidden className="size-3 text-sidebar-muted-foreground" />
                    ) : null}
                  </button>
                  <Menu>
                    <span className="opacity-0 group-any-hover/pick:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
                      <MenuTrigger
                        aria-label={gt`Options for ${{ name }}`}
                        render={<Button variant="ghost-muted" size="icon-xs" />}
                      >
                        <EllipsisIcon className="size-3.5" />
                      </MenuTrigger>
                    </span>
                    <MenuPopup align="end">
                      {recommendation ? (
                        <div className="max-w-60 px-2 py-1 text-xs text-muted-foreground">
                          {gt`Until ${{ date: new Date(recommendation.expiresAt).toLocaleString() }}`}
                        </div>
                      ) : typed?.lastTypedAt ? (
                        <div className="max-w-60 px-2 py-1 text-xs text-muted-foreground">
                          {gt`Last chat on ${{ date: new Date(typed.lastTypedAt).toLocaleDateString() }}`}
                        </div>
                      ) : null}
                      <MenuCheckboxItem
                        checked={kept}
                        onCheckedChange={() => section.toggleKeep(key)}
                      >
                        <T>Keep at the top</T>
                      </MenuCheckboxItem>
                      <MenuItem onClick={() => section.dismiss(key)}>
                        <T>Dismiss suggestion</T>
                      </MenuItem>
                    </MenuPopup>
                  </Menu>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

export function BotsHeader({ section, onOpenThread }: BotsProps) {
  const gt = useGT();
  const anchor = useRef<HTMLDivElement>(null);
  const startSessions = useStartForkBotSessions();
  const navigate = useNavigate();
  const sessionTargets = availableBotSessions(section.threads, `${useNowMinute()}Z`);
  const startAllSessions = async () => {
    if (!(await confirmForkBotSessions(sessionTargets, "fleet"))) return;
    startSessions(sessionTargets);
    await navigate({ to: "/bots/questions" });
  };
  return (
    <SortableSidebarMarker
      marker="bots-header"
      data-testid="sidebar-bots-header"
      className="relative -mb-px rounded-t-lg bg-sidebar-control-surface pt-1 pb-px"
    >
      <div
        className="flex items-center gap-1 ps-3 pe-1 text-xs font-medium text-sidebar-muted-foreground"
        ref={anchor}
        data-sidebar-row="shelf:bots"
      >
        <span className="flex-1">{section.expanded ? <T>Bot activity</T> : <T>Bots</T>}</span>
        <ForkBotDirectory
          anchor={anchor}
          threads={section.threads}
          lookup={section.grouping}
          onOpenThread={onOpenThread}
        />
        <Menu>
          <MenuTrigger
            aria-label={gt`Bot options`}
            render={<Button variant="ghost-muted" size="icon-xs" />}
          >
            <EllipsisIcon className="size-3.5" />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={() => void navigate({ to: "/bots/map" })}>
              <T>Bot map</T>
            </MenuItem>
            <MenuCheckboxItem checked={section.expanded} onCheckedChange={section.toggle}>
              <T>Bot activity</T>
            </MenuCheckboxItem>
            {section.expanded ? (
              <>
                <MenuCheckboxItem checked={section.showAll} onCheckedChange={section.toggleShowAll}>
                  <T>Show quiet bots</T>
                </MenuCheckboxItem>
                <MenuCheckboxItem
                  checked={section.nestOwned}
                  onCheckedChange={section.toggleNestOwned}
                >
                  <T>Group threads under bots</T>
                </MenuCheckboxItem>
              </>
            ) : null}
            <MenuSeparator />
            <MenuCheckboxItem checked={section.suggest} onCheckedChange={section.setSuggest}>
              <T>Show suggestions</T>
            </MenuCheckboxItem>
            {section.dismissed.length ? (
              <MenuItem onClick={section.restore}>
                <T>Restore dismissed suggestions</T>
              </MenuItem>
            ) : null}
            {sessionTargets.length > 0 ? (
              <>
                <MenuSeparator />
                <MenuItem onClick={() => void startAllSessions()}>
                  <T>Start /here with every bot</T>
                </MenuItem>
              </>
            ) : null}
          </MenuPopup>
        </Menu>
      </div>
      {!section.expanded && section.ordered.length > 0 ? (
        <div className={heading}>
          <T>Open chats</T>
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

const NOTICE_DOT_CLASS = {
  asking: "bg-warning",
  replied: "bg-primary",
  failed: "bg-error",
} satisfies Record<BotNotice, string>;

function BotFailedStatus() {
  const gt = useGT();
  return (
    <span className="inline-flex items-center gap-1 font-medium text-error-foreground">
      <CircleAlertIcon aria-hidden className="size-3.5 shrink-0" />
      <span data-status-text>{gt({ context: "thread status" })`Failed`}</span>
    </span>
  );
}

export { BotInboxBadge };

function SidebarBotLastRun(props: { readonly timestamp: string | null }) {
  if (props.timestamp === null) return null;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <HistoryIcon aria-hidden className="size-3 shrink-0 stroke-muted-foreground" />
      <div className="min-w-0 truncate text-foreground/75">
        <T>
          Last run <RelativeTimeLabel timestamp={props.timestamp} />
        </T>
      </div>
    </div>
  );
}

function BotGroupChevron(props: { readonly open: boolean }) {
  return (
    <ChevronRightIcon
      aria-hidden
      className={cn(
        "size-3 shrink-0 text-sidebar-muted-foreground transition-transform",
        props.open && "rotate-90",
      )}
    />
  );
}

/** Opens or closes the bots under a bot's row, without opening its thread. */
function BotGroupToggle(props: {
  readonly group: BotGroupView<BotThread>;
  readonly onToggle: (key: string) => void;
}) {
  const { group } = props;
  return (
    <button
      type="button"
      aria-label={group.label}
      aria-expanded={group.open}
      onClick={(event) => {
        event.stopPropagation();
        props.onToggle(group.key);
      }}
      onKeyDown={(event) => event.stopPropagation()}
      className="-m-1 inline-flex cursor-pointer rounded-sm p-1 hover:bg-sidebar-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <BotGroupChevron open={group.open} />
    </button>
  );
}

const GROUP_NOTICE_LIMIT = 4;

/** A collapsed group's spinner, and a dot for each member waiting on the user or failed. */
function BotGroupSignal(props: { readonly group: BotGroupView<BotThread> }) {
  const { group } = props;
  if (!group.working && group.notices.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      {group.working ? <Spinner size="xs" tone="muted" /> : null}
      {group.notices.length > 0 ? (
        <span aria-hidden className="inline-flex items-center gap-0.5">
          {group.notices.slice(0, GROUP_NOTICE_LIMIT).map((notice, index) => (
            <span
              // oxlint-disable-next-line react/no-array-index-key -- dots carry no identity of their own
              key={index}
              className={cn("size-1.5 rounded-full", NOTICE_DOT_CLASS[notice])}
            />
          ))}
        </span>
      ) : null}
    </span>
  );
}

/** Shows or hides one open group's quiet members; the section's Show all covers every group. */
function BotGroupRevealButton(props: {
  readonly group: BotGroupView<BotThread>;
  readonly onToggle: (name: string) => void;
  readonly className?: string;
}) {
  const gt = useGT();
  const { group } = props;
  const label = group.revealed
    ? gt`Showing all in ${{ group: group.label }}. Click to hide quiet ones`
    : gt`Quiet bots in ${{ group: group.label }} hidden. Click to show all`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            aria-pressed={group.revealed}
            onClick={(event) => {
              event.stopPropagation();
              props.onToggle(group.key);
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            className={cn(
              "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              props.className,
            )}
          />
        }
      >
        {group.revealed ? <EyeIcon className="size-3.5" /> : <EyeOffIcon className="size-3.5" />}
      </TooltipTrigger>
      <TooltipPopup side="top">{label}</TooltipPopup>
    </Tooltip>
  );
}

export function BotGroupHeader(props: {
  readonly marker: SidebarListMarker;
  readonly group: BotGroupView<BotThread>;
  readonly onToggle: (name: string) => void;
  readonly onToggleReveal: (name: string) => void;
}) {
  const { group } = props;
  const bot = useForkBot(group.iconThread.environmentId, group.iconThread.botId);
  const gt = useGT();
  const startSessions = useStartForkBotSessions();
  const openMenu = async (event: React.MouseEvent<HTMLButtonElement>) => {
    const api = readLocalApi();
    if (!api) return;
    event.preventDefault();
    event.stopPropagation();
    const { environmentId } = group.iconThread;
    const clicked = await settlePromise(() =>
      api.contextMenu.show(
        [
          {
            id: "bot:here-group",
            label: gt`Start /here with group…`,
            disabled: !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope),
          },
        ],
        { x: event.clientX, y: event.clientY },
        "mouse",
      ),
    );
    if (clicked._tag === "Success" && clicked.value === "bot:here-group")
      await startForkBotGroup(environmentId, { group: group.label }, startSessions);
  };
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid="sidebar-bot-group"
      className="group/bot-group relative -mb-px bg-sidebar-control-surface px-0.5 pb-px"
    >
      <button
        type="button"
        aria-expanded={group.open}
        onContextMenu={(event) => void openMenu(event)}
        onClick={() => props.onToggle(group.key)}
        className={cn(
          "flex h-7 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-start text-sidebar-foreground hover:bg-sidebar-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          !group.open &&
            group.notices.length === 0 &&
            group.inbox.count === 0 &&
            !group.working &&
            "opacity-55",
        )}
      >
        <span className="inline-flex shrink-0 items-center gap-1">
          <BotGroupChevron open={group.open} />
          <ForkBotIcon bot={bot} />
        </span>
        <span className="min-w-0 truncate text-sm font-medium">{group.label}</span>
        {group.open ? null : <BotInboxBadge {...group.inbox} />}
        <span className="flex-1" />
        {group.open ? null : <BotGroupSignal group={group} />}
      </button>
      {/* A sibling of the header's button, which cannot hold another; shown on hover or focus. */}
      {group.canReveal ? (
        <BotGroupRevealButton
          group={group}
          onToggle={props.onToggleReveal}
          // Shown on hover, and always while the group shows its quiet bots, so that state is never hidden.
          className={cn(
            "absolute inset-y-0.5 end-2 px-1 opacity-0 group-hover/bot-group:opacity-100 focus-visible:opacity-100",
            group.revealed && "opacity-100",
          )}
        />
      ) : null}
    </SortableSidebarMarker>
  );
}

const TEXT_ITEM_CLASS_NAME =
  "min-w-0 max-w-max basis-0 grow-[100] truncate text-secondary-label text-xs";

/** What a bot row draws beyond an ordinary thread card: its own items, status, and dimming. */
export function sidebarBotRow(
  thread: BotThread,
  input: {
    readonly inbox: BotInboxCount;
    readonly row: BotSectionRow<BotThread> | undefined;
    readonly nowMs: number;
    readonly grouping: (thread: BotThread) => BotGrouping | null;
    readonly nextRunAt: (thread: BotThread) => string | null;
    readonly onToggleGroup: (name: string) => void;
    readonly onToggleReveal: (name: string) => void;
  },
): ForkBotRowView {
  const { row } = input;
  const { nowMs } = input;
  const state = row?.state ?? botRowState(thread, nowMs);
  const group = row?.group;
  const collapsed = group !== undefined && !group.open;
  const lastRun = thread.latestRun?.completedAt ?? thread.latestRun?.startedAt ?? null;
  const icon = <SidebarBotIcon environmentId={thread.environmentId} botId={thread.botId} />;
  const item = (token: SidebarRowToken) => {
    switch (token.id) {
      case "botIcon":
        if (group !== undefined && row?.depth === 0) {
          return (
            <span className="inline-flex shrink-0 items-center gap-1">
              <BotGroupToggle group={group} onToggle={input.onToggleGroup} />
              {icon}
            </span>
          );
        }
        // An ungrouped row keeps a chevron's width beside groups, so the icons line up.
        return row?.gutter ? (
          <span className="inline-flex shrink-0 items-center gap-1">
            <span aria-hidden className="size-3 shrink-0" />
            {icon}
          </span>
        ) : (
          icon
        );
      case "botAsks":
        return <BotInboxBadge {...(collapsed ? group.inbox : input.inbox)} />;
      case "botStatus":
        return thread.botReport?.status ? (
          <span className={TEXT_ITEM_CLASS_NAME}>{thread.botReport.status}</span>
        ) : null;
      case "botNextRun": {
        const next = input.nextRunAt(thread);
        return next === null ? null : (
          <span className="inline-flex shrink-0 items-center gap-1 text-secondary-label text-xs">
            <CalendarClockIcon aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
            <ScheduledRelativeLabel value={next} />
          </span>
        );
      }
      case "botGroup": {
        const name = input.grouping(thread)?.group;
        return name === undefined ? null : <span className={TEXT_ITEM_CLASS_NAME}>{name}</span>;
      }
      // ponytail: "botHubReport" renders nothing until a hub report reaches the client.
      default:
        return null;
    }
  };
  return {
    label:
      group === undefined ? undefined : (
        <span className="min-w-0 truncate text-start text-sm font-medium text-foreground">
          {group.label}
        </span>
      ),
    indent: row?.depth ?? 0,
    toggle: group && <BotGroupToggle group={group} onToggle={input.onToggleGroup} />,
    dimmed: row?.dimmed ?? state === "quiet",
    urgent: state === "asking",
    status:
      collapsed && (group.working || group.notices.length > 0) ? (
        <BotGroupSignal group={group} />
      ) : state === "failed" ? (
        <BotFailedStatus />
      ) : state === "working" ? (
        <Spinner size="xs" tone="muted" />
      ) : group?.revealed ? (
        // A lead whose group shows its quiet bots says so where the time sits; hover offers the toggle.
        <EyeIcon aria-hidden className="size-3.5 text-muted-foreground" />
      ) : null,
    item,
    tooltipLine: <SidebarBotLastRun timestamp={lastRun} />,
    ...(group?.canReveal
      ? {
          hoverAction: (
            <BotGroupRevealButton
              group={group}
              onToggle={input.onToggleReveal}
              className="px-1.5"
            />
          ),
        }
      : {}),
  };
}
